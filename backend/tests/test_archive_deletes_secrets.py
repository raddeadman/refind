"""Archiving deletes the item's itemSecrets in the same transaction (§4.1 itemSecrets "Delete")."""

import pytest
from beanie import PydanticObjectId

from app.models import AuditLog, Category, ItemSecret, VerificationQuestion
from app.models.common import ItemStatus, Role
from app.security import hash_secret
from app.services import item_service

from .conftest import auth
from .test_archive_stale import NOW, item
from .test_claims_api import TWO_QUESTIONS, report
from .test_matching import LOST


@pytest.fixture(autouse=True)
async def categories():
    await Category(code="wallets", name="Wallets").insert()


async def secret_for(doc) -> ItemSecret:
    return await ItemSecret(itemId=doc.id, verification=[
        VerificationQuestion(question="What colour?", answerHash=hash_secret("blue"))]).insert()


async def test_officer_archive_deletes_the_secret(client, make_user):
    officer = await make_user(Role.officer)
    found = await report(client, officer, TWO_QUESTIONS)
    assert await ItemSecret.count() == 1

    r = await client.post(f"/api/items/{found['id']}/archive", json={"note": "Donated"}, headers=auth(officer))
    assert r.status_code == 200 and r.json()["status"] == "archived"
    assert await ItemSecret.count() == 0
    audit = await AuditLog.find_one(AuditLog.action == "item.archive")
    assert audit.changes["secretDeleted"] is True


async def test_claim_on_archived_item_is_refused(client, make_user):
    officer = await make_user(Role.officer)
    found = await report(client, officer, TWO_QUESTIONS)
    await client.post(f"/api/items/{found['id']}/archive", json={"note": None}, headers=auth(officer))
    user = await make_user()
    assert (await client.get(f"/api/items/{found['id']}/questions", headers=auth(user))).status_code in (404, 409)


async def test_withdrawing_a_lost_report_without_secret_still_works(client, make_user):
    user = await make_user()
    lost = await report(client, user, LOST)
    r = await client.post(f"/api/items/{lost['id']}/archive", json={"note": None}, headers=auth(user))
    assert r.status_code == 200
    audit = await AuditLog.find_one(AuditLog.action == "item.archive")
    assert audit.changes["secretDeleted"] is False


async def test_other_items_keep_their_secrets(client, make_user):
    officer = await make_user(Role.officer)
    a = await report(client, officer, TWO_QUESTIONS)
    b = await report(client, officer, TWO_QUESTIONS)
    await client.post(f"/api/items/{a['id']}/archive", json={"note": None}, headers=auth(officer))
    remaining = await ItemSecret.find_all().to_list()
    assert [str(s.itemId) for s in remaining] == [b["id"]]


async def test_archive_stale_deletes_secrets_of_archived_items_only(make_user):
    user = await make_user()
    old, recent, claimed = await item(user, 61), await item(user, 5), await item(user, 100, ItemStatus.claimed)
    for doc in (old, recent, claimed):
        await secret_for(doc)

    assert await item_service.archive_stale(NOW) == 1
    assert {s.itemId for s in await ItemSecret.find_all().to_list()} == {recent.id, claimed.id}
    audit = await AuditLog.find_one(AuditLog.action == "item.archive_stale")
    assert audit.targetId == old.id and audit.changes["secretDeleted"] is True


async def test_secret_kept_if_archive_fails(client, make_user):
    """A refused archive (already archived) leaves nothing half-done."""
    officer = await make_user(Role.officer)
    found = await report(client, officer, TWO_QUESTIONS)
    url = f"/api/items/{found['id']}/archive"
    await client.post(url, json={"note": None}, headers=auth(officer))
    await secret_for(await item_service.get_item(PydanticObjectId(found["id"])))  # pretend one came back
    r = await client.post(url, json={"note": None}, headers=auth(officer))
    assert r.status_code == 409
    assert await ItemSecret.count() == 1
