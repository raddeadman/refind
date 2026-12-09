"""Officer replaces a found item's verification questions before any claim (§4.1 itemSecrets "Update")."""

import pytest

from app.models import AuditLog, Category, Claim, ItemSecret
from app.models.common import ClaimStatus, Role

from .conftest import auth
from .test_claims_api import RIGHT, TWO_QUESTIONS, WRONG, claim, report
from .test_matching import LOST

NEW = {"verification": [
    {"question": "  What sticker is on the back? ", "answer": "NASA"},
    {"question": "What is the card holder made of?", "answer": "Leather"},
    {"question": "Whose photo is inside?", "answer": "My sister"},
]}


@pytest.fixture(autouse=True)
async def categories():
    await Category(code="wallets", name="Wallets").insert()


@pytest.fixture
async def found(client, make_user):
    return await report(client, await make_user(Role.officer), TWO_QUESTIONS)


def url(item):
    return f"/api/items/{item['id']}/questions"


async def test_officer_replaces_questions(client, make_user, found):
    officer = await make_user(Role.officer)
    r = await client.put(url(found), json=NEW, headers=auth(officer))
    assert r.status_code == 200, r.text
    assert r.json()["questions"] == ["What sticker is on the back?", "What is the card holder made of?",
                                     "Whose photo is inside?"]
    assert "NASA" not in r.text and "answerHash" not in r.text

    # Claimants see the new questions, and only the new answers work.
    user = await make_user()
    shown = (await client.get(url(found), headers=auth(user))).json()["questions"]
    assert shown == r.json()["questions"]
    assert (await claim(client, user, found, RIGHT + ["x"])).status_code == 400
    ok = await claim(client, await make_user(), found, ["nasa", "LEATHER", "my sister!"])
    assert ok.status_code == 201, ok.text

    audit = await AuditLog.find_one(AuditLog.action == "itemSecret.replace_questions")
    assert audit.actorId == officer.id and len(audit.changes["questions"]) == 3
    assert "NASA" not in str(audit.changes) and "Leather" not in str(audit.changes)


async def test_answers_are_stored_hashed(client, make_user, found):
    await client.put(url(found), json=NEW, headers=auth(await make_user(Role.officer)))
    secret = await ItemSecret.find_one()
    assert all(q.answerHash.startswith("$2") for q in secret.verification)
    assert "NASA" not in secret.model_dump_json()


async def test_admin_can_replace_questions(client, make_user, found):
    r = await client.put(url(found), json=NEW, headers=auth(await make_user(Role.admin)))
    assert r.status_code == 200


@pytest.mark.parametrize("status", [ClaimStatus.pending, ClaimStatus.locked, ClaimStatus.rejected, ClaimStatus.withdrawn])
async def test_refused_once_anyone_has_claimed(client, make_user, found, status):
    user = await make_user()
    assert (await claim(client, user, found, WRONG if status == ClaimStatus.locked else RIGHT)).status_code in (201, 400)
    stored = await Claim.find_one()
    await stored.set({"status": status})
    before = (await ItemSecret.find_one()).verification
    r = await client.put(url(found), json=NEW, headers=auth(await make_user(Role.officer)))
    assert r.status_code == 409 and "already claimed" in r.json()["detail"]
    assert (await ItemSecret.find_one()).verification == before


async def test_refused_for_items_that_cannot_be_claimed(client, make_user, found):
    officer = await make_user(Role.officer)
    await client.post(f"/api/items/{found['id']}/archive", json={"note": None}, headers=auth(officer))
    r = await client.put(url(found), json=NEW, headers=auth(officer))
    assert r.status_code == 409


async def test_lost_report_has_no_questions(client, make_user):
    lost = await report(client, await make_user(), LOST)
    r = await client.put(url(lost), json=NEW, headers=auth(await make_user(Role.officer)))
    assert r.status_code == 404


async def test_students_and_guests_cannot(client, make_user, found):
    assert (await client.put(url(found), json=NEW)).status_code == 401
    assert (await client.put(url(found), json=NEW, headers=auth(await make_user()))).status_code == 403


@pytest.mark.parametrize("body", [
    {"verification": []},
    {"verification": [{"question": "Q?", "answer": "x"}] * 6},
    {"verification": [{"question": "What colour?", "answer": ""}]},
    {"verification": [{"question": "What colour?"}]},
    {"verification": [{"question": "What colour?", "answer": "red"}], "extra": 1},
])
async def test_invalid_input_is_422(client, make_user, found, body):
    r = await client.put(url(found), json=body, headers=auth(await make_user(Role.officer)))
    assert r.status_code == 422
