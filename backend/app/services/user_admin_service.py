"""User administration: list/search users, change roles, disable/enable (§5.1).

Owner: Abdullah. Admin only (the router uses AdminUser). Rules:
  * every change is a guarded update: the filter includes the role or
    status the admin saw, so a lost race (another admin got there first)
    changes nothing and is a 409;
  * an admin can never change their own role or disable themselves, so
    there is always at least one admin left;
  * the change and its audit entry commit together in one transaction.
Disabling takes effect on the user's next request: deps.get_optional_user
reloads the user every time and rejects disabled accounts.
"""

import re
from typing import Any

from beanie import PydanticObjectId
from pymongo.asynchronous.client_session import AsyncClientSession

from ..db import run_in_transaction
from ..errors import Conflict, Forbidden, NotFound
from ..models import User
from ..models.common import Role, UserStatus
from ..schemas.user import UserOut, UserPage
from . import audit_service


async def list_users(
    *, q: str | None = None, role: Role | None = None, status: UserStatus | None = None,
    page: int = 1, page_size: int = 20,
) -> UserPage:
    query: dict[str, Any] = {}
    if q:
        # Escaped, so the text is matched literally and can never be a regex
        # injection. Case-insensitive "contains" on name or email.
        pattern = {"$regex": re.escape(q.strip()), "$options": "i"}
        query["$or"] = [{"name": pattern}, {"email": pattern}]
    if role is not None:
        query["role"] = role.value
    if status is not None:
        query["status"] = status.value
    total = await User.find(query).count()
    users = await User.find(query).sort("-createdAt").skip((page - 1) * page_size).limit(page_size).to_list()
    return UserPage(items=[UserOut.of(u) for u in users], total=total, page=page, pageSize=page_size)


async def _guarded_set(
    user_id: PydanticObjectId, admin: User, field: str, expected: str, new: str, action: str, extra: dict | None = None
) -> User:
    if user_id == admin.id:
        raise Forbidden("You cannot change your own role or disable your own account")

    async def txn(session: AsyncClientSession) -> User:
        result = await User.get_pymongo_collection().update_one(
            {"_id": user_id, field: expected}, {"$set": {field: new}}, session=session
        )
        if result.matched_count == 0:
            if await User.get(user_id, session=session) is None:
                raise NotFound("User not found")
            raise Conflict(f"This user's {field} changed since you loaded it; reload and try again")
        if result.modified_count:
            await audit_service.log(admin.id, action, "users", user_id,
                                    {field: [expected, new], **(extra or {})}, session=session)
        return await User.get(user_id, session=session)

    return await run_in_transaction(txn)


async def change_role(user_id: PydanticObjectId, role: Role, current_role: Role, admin: User) -> UserOut:
    user = await _guarded_set(user_id, admin, "role", current_role.value, role.value, "user.role")
    return UserOut.of(user)


async def set_status(user_id: PydanticObjectId, status: UserStatus, current_status: UserStatus, admin: User) -> UserOut:
    if status == UserStatus.disabled:
        new, action = UserStatus.disabled, "user.disable"
        if current_status == UserStatus.disabled:
            raise Conflict("This account is already disabled")
    else:
        if current_status != UserStatus.disabled:
            raise Conflict("Only a disabled account can be enabled")
        # Re-enabling must not skip email verification: an account with a
        # pending verification token goes back to unverified.
        target = await User.get(user_id)
        if target is None:
            raise NotFound("User not found")
        new = UserStatus.unverified if target.emailVerification is not None else UserStatus.active
        action = "user.enable"
    user = await _guarded_set(user_id, admin, "status", current_status.value, new.value, action)
    return UserOut.of(user)
