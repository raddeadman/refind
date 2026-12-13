"""Photo reveal (dev branch): a claimant with correct answers may see the
found item's photos, then answer "This is mine" or "Not mine"."""

import pytest

from app.models import AuditLog, Category, Claim
from app.models.common import ClaimStatus, Role

from .conftest import auth
from .test_claims_api import RIGHT, TWO_QUESTIONS, WRONG, claim, report
from .test_items_api import PNG


@pytest.fixture(autouse=True)
async def categories():
    await Category(code="wallets", name="Wallets").insert()


@pytest.fixture
async def found_with_photo(client, make_user):
    officer = await make_user(Role.officer)
    item = await report(client, officer, TWO_QUESTIONS)
    response = await client.post(f"/api/items/{item['id']}/photos", files=[("files", ("a.png", PNG, "image/png"))],
                                 headers=auth(officer))
    assert response.status_code == 200, response.text
    return item | {"photoIds": response.json()["photoIds"], "officer": officer}


async def reveal(client, user, claim_id):
    return await client.post(f"/api/claims/{claim_id}/reveal-photos", headers=auth(user))


async def respond(client, user, claim_id, mine):
    return await client.post(f"/api/claims/{claim_id}/photo-response", json={"mine": mine}, headers=auth(user))


async def test_photos_hidden_until_revealed(client, make_user, found_with_photo):
    user = await make_user()
    body = (await claim(client, user, found_with_photo, RIGHT)).json()
    url = f"/api/photos/{found_with_photo['photoIds'][0]}"

    # Correct answers alone do not show the photo.
    assert body["photoIds"] == [] and body["photoRevealedAt"] is None
    assert (await client.get(url, headers=auth(user))).status_code == 404

    revealed = await reveal(client, user, body["id"])
    assert revealed.status_code == 200, revealed.text
    assert revealed.json()["photoIds"] == found_with_photo["photoIds"]
    assert revealed.json()["photoRevealedAt"] is not None
    download = await client.get(url, headers=auth(user))
    assert download.status_code == 200 and download.content == PNG

    # Revealing again is fine and logged once.
    assert (await reveal(client, user, body["id"])).status_code == 200
    assert await AuditLog.find(AuditLog.action == "claim.photo_reveal").count() == 1


async def test_no_reveal_without_correct_answers(client, make_user, found_with_photo):
    user, other = await make_user(), await make_user()
    assert (await claim(client, user, found_with_photo, WRONG)).status_code == 400
    stored = await Claim.find_one()
    # A claim with only wrong tries cannot reveal.
    assert (await reveal(client, user, stored.id)).status_code == 409
    # Someone else's claim is not found.
    ok = (await claim(client, other, found_with_photo, RIGHT)).json()
    assert (await reveal(client, user, ok["id"])).status_code == 404
    # Another user still cannot download the photo.
    url = f"/api/photos/{found_with_photo['photoIds'][0]}"
    assert (await client.get(url, headers=auth(user))).status_code == 404


async def test_this_is_mine_is_shown_to_the_officer(client, make_user, found_with_photo):
    user, officer = await make_user(), found_with_photo["officer"]
    body = (await claim(client, user, found_with_photo, RIGHT)).json()
    assert (await respond(client, user, body["id"], True)).status_code == 409  # photos first
    await reveal(client, user, body["id"])

    confirmed = await respond(client, user, body["id"], True)
    assert confirmed.status_code == 200 and confirmed.json()["claimantConfirmedAt"] is not None
    assert confirmed.json()["status"] == "pending"
    assert (await respond(client, user, body["id"], False)).status_code == 409  # answered already

    queue = (await client.get("/api/claims/review", headers=auth(officer))).json()
    assert queue["items"][0]["claimantConfirmedAt"] is not None
    assert await AuditLog.find(AuditLog.action == "claim.confirm_mine").count() == 1

    # Approval still works as before.
    assert (await client.post(f"/api/claims/{body['id']}/approve", headers=auth(officer))).status_code == 200


async def test_not_mine_withdraws_and_hides_the_photo(client, make_user, found_with_photo):
    user = await make_user()
    body = (await claim(client, user, found_with_photo, RIGHT)).json()
    await reveal(client, user, body["id"])
    response = await respond(client, user, body["id"], False)
    assert response.status_code == 200 and response.json()["status"] == "withdrawn"
    assert response.json()["photoIds"] == []
    url = f"/api/photos/{found_with_photo['photoIds'][0]}"
    assert (await client.get(url, headers=auth(user))).status_code == 404
    assert (await Claim.get(body["id"])).status == ClaimStatus.withdrawn
