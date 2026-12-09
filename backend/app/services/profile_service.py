"""Edit my own profile (§4.1 users: "Edit profile"). Owner: Faisal.

Only the name, phone and preferred contact can change. Email, student ID,
role and status are not part of ProfileUpdate, so a user can never change
them here. The change and its audit entry commit together.
"""

from pymongo.asynchronous.client_session import AsyncClientSession

from ..db import run_in_transaction
from ..errors import InvalidInput
from ..models import User
from ..schemas.user import ProfileUpdate, UserOut
from . import audit_service


async def update_profile(user: User, data: ProfileUpdate) -> UserOut:
    sent = data.model_fields_set
    changes: dict = {}
    if "name" in sent:
        if data.name is None or not data.name.strip():
            raise InvalidInput("Name cannot be empty")
        changes["name"] = data.name.strip()
    if "phone" in sent:
        changes["profile.phone"] = data.phone.strip() if data.phone else None
    if "preferredContact" in sent and data.preferredContact is not None:
        changes["profile.preferredContact"] = data.preferredContact

    phone = changes.get("profile.phone", user.profile.phone)
    contact = changes.get("profile.preferredContact", user.profile.preferredContact)
    if contact == "phone" and not phone:
        raise InvalidInput("Add a phone number before choosing phone as your preferred contact")

    # Only fields whose value really changes are written and audited.
    before = {"name": user.name, "profile.phone": user.profile.phone,
              "profile.preferredContact": user.profile.preferredContact}
    changes = {k: v for k, v in changes.items() if before[k] != v}
    if not changes:
        return UserOut.of(user)

    async def txn(session: AsyncClientSession) -> User:
        await User.get_pymongo_collection().update_one({"_id": user.id}, {"$set": changes}, session=session)
        await audit_service.log(user.id, "user.update_profile", "users", user.id,
                                {k: [before[k], v] for k, v in changes.items()}, session=session)
        return await User.get(user.id, session=session)

    return UserOut.of(await run_in_transaction(txn))
