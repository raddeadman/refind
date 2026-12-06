"""User administration: list/search, change role, disable/enable (admin only)."""

from datetime import UTC, datetime, timedelta

import pytest

from app.models import AuditLog, User
from app.models.common import Role, UserStatus
from app.models.user import EmailVerification

from .conftest import auth


def role_url(user):
    return f"/api/users/{user.id}/role"


def status_url(user):
    return f"/api/users/{user.id}/status"


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", lambda u: "/api/users", None),
        ("PATCH", role_url, {"role": "officer", "currentRole": "user"}),
        ("PATCH", status_url, {"status": "disabled", "currentStatus": "active"}),
    ],
    ids=["list", "role", "status"],
)
async def test_only_admins(client, make_user, method, path, body):
    target = await make_user()
    assert (await client.request(method, path(target), json=body)).status_code == 401
    for role in (Role.user, Role.officer):
        caller = await make_user(role)
        response = await client.request(method, path(target), json=body, headers=auth(caller))
        assert response.status_code == 403, role
    # An unverified admin is not active, so is refused like any other unverified user.
    unverified_admin = await make_user(Role.admin, UserStatus.unverified)
    assert (await client.request(method, path(target), json=body, headers=auth(unverified_admin))).status_code == 403
    assert (await User.get(target.id)).role == Role.user and (await User.get(target.id)).status == UserStatus.active
    assert await AuditLog.count() == 0


async def test_list_and_search(client, make_user):
    admin = await make_user(Role.admin)
    await make_user(Role.officer)
    alice = await make_user(email="alice.smith@" + admin.email.split("@")[1])
    await alice.set({"name": "Alice Smith"})
    await make_user(status=UserStatus.disabled)

    page = (await client.get("/api/users", headers=auth(admin))).json()
    assert page["total"] == 4
    assert not {"passwordHash", "googleSub", "emailVerification"} & set(page["items"][0])

    assert [u["id"] for u in (await client.get("/api/users?q=ALICE", headers=auth(admin))).json()["items"]] == [str(alice.id)]
    assert (await client.get("/api/users?role=officer", headers=auth(admin))).json()["total"] == 1
    assert (await client.get("/api/users?status=disabled", headers=auth(admin))).json()["total"] == 1
    # Regex characters are matched literally, never as a pattern.
    assert (await client.get("/api/users?q=.*", headers=auth(admin))).json()["total"] == 0
    assert (await client.get("/api/users?role=root", headers=auth(admin))).status_code == 422
    assert (await client.get("/api/users?pageSize=500", headers=auth(admin))).status_code == 422


async def test_change_role_is_guarded_and_audited(client, make_user):
    admin, target = await make_user(Role.admin), await make_user()
    response = await client.patch(role_url(target), json={"role": "officer", "currentRole": "user"},
                                  headers=auth(admin))
    assert response.status_code == 200 and response.json()["role"] == "officer"
    entry = await AuditLog.find_one(AuditLog.action == "user.role")
    assert entry.actorId == admin.id and entry.targetId == target.id
    assert entry.changes == {"role": ["user", "officer"]}

    # A second admin still looking at the old role loses the race.
    stale = await client.patch(role_url(target), json={"role": "admin", "currentRole": "user"}, headers=auth(admin))
    assert stale.status_code == 409
    assert (await User.get(target.id)).role == Role.officer
    assert await AuditLog.find(AuditLog.action == "user.role").count() == 1

    # The new role applies at once: the officer can now open the staff-only match list.
    assert (await client.get("/api/matches", headers=auth(await User.get(target.id)))).status_code == 200


async def test_admin_cannot_demote_or_disable_themselves(client, make_user):
    admin = await make_user(Role.admin)
    assert (await client.patch(role_url(admin), json={"role": "user", "currentRole": "admin"},
                               headers=auth(admin))).status_code == 403
    assert (await client.patch(status_url(admin), json={"status": "disabled", "currentStatus": "active"},
                               headers=auth(admin))).status_code == 403
    me = await User.get(admin.id)
    assert me.role == Role.admin and me.status == UserStatus.active
    assert await AuditLog.count() == 0


async def test_admin_can_demote_another_admin(client, make_user):
    admin, other = await make_user(Role.admin), await make_user(Role.admin)
    response = await client.patch(role_url(other), json={"role": "user", "currentRole": "admin"}, headers=auth(admin))
    assert response.status_code == 200
    # The demoted admin loses admin access on their next request.
    assert (await client.get("/api/users", headers=auth(await User.get(other.id)))).status_code == 403


async def test_disable_blocks_at_once_and_enable_restores(client, make_user):
    admin, target = await make_user(Role.admin), await make_user()
    headers = auth(target)  # token issued before the account is disabled
    assert (await client.get("/api/notifications", headers=headers)).status_code == 200

    response = await client.patch(status_url(target), json={"status": "disabled", "currentStatus": "active"},
                                  headers=auth(admin))
    assert response.status_code == 200 and response.json()["status"] == "disabled"
    assert (await client.get("/api/notifications", headers=headers)).status_code == 401
    assert (await client.patch(status_url(target), json={"status": "disabled", "currentStatus": "disabled"},
                               headers=auth(admin))).status_code == 409

    response = await client.patch(status_url(target), json={"status": "active", "currentStatus": "disabled"},
                                  headers=auth(admin))
    assert response.status_code == 200 and response.json()["status"] == "active"
    assert (await client.get("/api/notifications", headers=headers)).status_code == 200
    actions = [e.action async for e in AuditLog.find().sort("+timestamp")]
    assert sorted(actions) == ["user.disable", "user.enable"]


async def test_enable_keeps_pending_verification(client, make_user):
    admin, target = await make_user(Role.admin), await make_user(status=UserStatus.disabled)
    await target.set({"emailVerification": EmailVerification(tokenHash="x" * 64,
                                                              expiresAt=datetime.now(UTC) + timedelta(days=1))})
    response = await client.patch(status_url(target), json={"status": "active", "currentStatus": "disabled"},
                                  headers=auth(admin))
    assert response.status_code == 200 and response.json()["status"] == "unverified"


async def test_stale_status_and_bad_bodies(client, make_user):
    admin, target = await make_user(Role.admin), await make_user()
    assert (await client.patch(status_url(target), json={"status": "active", "currentStatus": "active"},
                               headers=auth(admin))).status_code == 409
    assert (await client.patch(status_url(target), json={"status": "unverified", "currentStatus": "active"},
                               headers=auth(admin))).status_code == 422
    assert (await client.patch(role_url(target), json={"role": "officer"}, headers=auth(admin))).status_code == 422
    assert (await client.patch(role_url(target), json={"role": "officer", "currentRole": "user", "status": "x"},
                               headers=auth(admin))).status_code == 422
    missing = "/api/users/0123456789abcdef01234567/role"
    assert (await client.patch(missing, json={"role": "officer", "currentRole": "user"},
                               headers=auth(admin))).status_code == 404
