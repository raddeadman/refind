"""Edit my own profile: PATCH /api/users/me (§4.1 users "Edit profile"). Owner: Faisal."""

from app.models import AuditLog, User
from app.models.common import Role, UserStatus

from .conftest import auth

URL = "/api/users/me"


async def test_user_edits_name_phone_and_contact(client, make_user):
    user = await make_user()
    r = await client.patch(URL, headers=auth(user),
                           json={"name": "  Sara Ali ", "phone": "+973 3312 3456", "preferredContact": "phone"})
    assert r.status_code == 200
    body = r.json()
    assert body["name"] == "Sara Ali"
    assert body["profile"] == {"phone": "+973 3312 3456", "preferredContact": "phone"}
    stored = await User.get(user.id)
    assert stored.name == "Sara Ali" and stored.profile.preferredContact == "phone"

    audit = await AuditLog.find_one(AuditLog.action == "user.update_profile")
    assert audit.actorId == user.id and audit.targetId == user.id
    assert audit.changes["name"] == [user.name, "Sara Ali"]


async def test_fields_left_out_are_unchanged(client, make_user):
    user = await make_user()
    await client.patch(URL, headers=auth(user), json={"phone": "+973 3312 3456"})
    r = await client.patch(URL, headers=auth(user), json={"name": "New name"})
    assert r.json()["profile"]["phone"] == "+973 3312 3456"


async def test_phone_null_removes_it(client, make_user):
    user = await make_user()
    await client.patch(URL, headers=auth(user), json={"phone": "+973 3312 3456"})
    r = await client.patch(URL, headers=auth(user), json={"phone": None})
    assert r.status_code == 200 and r.json()["profile"]["phone"] is None


async def test_phone_contact_needs_a_phone_number(client, make_user):
    user = await make_user()
    r = await client.patch(URL, headers=auth(user), json={"preferredContact": "phone"})
    assert r.status_code == 422 and "phone number" in r.json()["detail"]
    # Removing the phone while phone is the preferred contact is refused too.
    await client.patch(URL, headers=auth(user), json={"phone": "33123456", "preferredContact": "phone"})
    r = await client.patch(URL, headers=auth(user), json={"phone": None})
    assert r.status_code == 422


async def test_no_change_writes_no_audit_entry(client, make_user):
    user = await make_user()
    r = await client.patch(URL, headers=auth(user), json={"name": user.name})
    assert r.status_code == 200
    assert await AuditLog.find(AuditLog.action == "user.update_profile").count() == 0


async def test_invalid_input_is_422(client, make_user):
    user = await make_user()
    for body in ({"name": ""}, {"name": None}, {"phone": "call me"}, {"preferredContact": "fax"}):
        r = await client.patch(URL, headers=auth(user), json=body)
        assert r.status_code == 422, body


async def test_email_role_status_and_student_id_cannot_be_changed(client, make_user):
    user = await make_user()
    for body in ({"email": "x@aubh.edu.bh"}, {"role": "admin"}, {"status": "active"}, {"studentId": "F2399999"}):
        r = await client.patch(URL, headers=auth(user), json=body)
        assert r.status_code == 422, body  # StrictModel: unknown fields are refused
    stored = await User.get(user.id)
    assert stored.role == Role.user and stored.email == user.email


async def test_needs_login(client):
    assert (await client.patch(URL, json={"name": "x"})).status_code == 401


async def test_disabled_account_is_refused(client, make_user):
    user = await make_user(status=UserStatus.disabled)
    r = await client.patch(URL, headers=auth(user), json={"name": "x"})
    assert r.status_code in (401, 403)


async def test_unverified_user_can_edit_their_profile(client, make_user):
    user = await make_user(status=UserStatus.unverified)
    r = await client.patch(URL, headers=auth(user), json={"name": "Still verifying"})
    assert r.status_code == 200


async def test_admin_routes_still_work(client, make_user):
    admin, other = await make_user(Role.admin), await make_user()
    r = await client.patch(f"/api/users/{other.id}/role", headers=auth(admin),
                           json={"role": "officer", "currentRole": "user"})
    assert r.status_code == 200
