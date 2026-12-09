"""Items: report, search, view, edit, withdraw (§3, §4.2, §5.1).

Owner: Faisal. Visibility rules live here, in one place:
  * reporter, officers and admins get the full view of an item;
  * everybody else only sees found items that are still open or matched
    (lost reports are private), as the public or member view.
"""

from datetime import datetime, timedelta
from typing import Any, Literal

from beanie import PydanticObjectId
from pydantic import ValidationError
from pymongo.asynchronous.client_session import AsyncClientSession

from ..db import run_in_transaction
from ..errors import Conflict, Forbidden, InvalidInput, NotFound
from ..models import Category, Claim, Item, ItemSecret, StatusChange, User, VerificationQuestion
from ..models.common import ClaimStatus, ItemStatus, ItemType, Role, utcnow
from ..schemas.item import ItemCreate, ItemPage, ItemPublic, ItemUpdate, midnight_utc, view_of
from ..security import hash_secret
from . import audit_service, matching_service

STAFF = {Role.officer, Role.admin}
# Statuses a non-owner may see, and in which the reporter may still edit.
VISIBLE = (ItemStatus.open, ItemStatus.matched)
MAX_PAGE_SIZE = 50
# An edit to one of these can make new matches, so matching runs again.
MATCH_FIELDS = {"category", "location", "date", "approxTime", "attributes"}

Access = Literal["public", "member", "full"]


# ------------------------------------------------------------ visibility


def is_staff(user: User | None) -> bool:
    return user is not None and user.role in STAFF


def has_full_access(item: Item, user: User | None) -> bool:
    return user is not None and (user.role in STAFF or user.id == item.reporterId)


def access_for(item: Item, user: User | None) -> Access:
    if has_full_access(item, user):
        return "full"
    return "member" if user is not None else "public"


def can_see(item: Item, user: User | None) -> bool:
    return has_full_access(item, user) or (item.type == ItemType.found and item.status in VISIBLE)


def to_view(item: Item, user: User | None) -> ItemPublic:
    return view_of(item, access_for(item, user))


async def get_item(item_id: PydanticObjectId, session: AsyncClientSession | None = None) -> Item:
    item = await Item.get(item_id, session=session)
    if item is None:
        raise NotFound("Item not found")
    return item


async def get_visible(item_id: PydanticObjectId, user: User | None) -> Item:
    item = await get_item(item_id)
    # 404, not 403, so private reports do not reveal that they exist.
    if not can_see(item, user):
        raise NotFound("Item not found")
    return item


async def _check_category(code: str, session: AsyncClientSession) -> None:
    if await Category.find_one(Category.code == code, session=session) is None:
        raise InvalidInput(f"Unknown category '{code}'")


# ---------------------------------------------------------------- create


async def create(data: ItemCreate, reporter: User) -> Item:
    """Insert the item, and for a found item its itemSecrets, in one transaction."""
    # bcrypt is slow: hash once, outside the transaction (which may retry).
    secret_questions = [
        VerificationQuestion(question=v.question.strip(), answerHash=hash_secret(v.answer)) for v in data.verification
    ]
    serial_hash = hash_secret(data.serialNumber) if data.serialNumber else None

    async def txn(session: AsyncClientSession) -> Item:
        await _check_category(data.category, session)
        item = Item(
            **data.model_dump(include={"type", "title", "category", "attributes", "description", "location",
                                       "approxTime", "heldAt"}),
            date=midnight_utc(data.date),
            reporterId=reporter.id,
        )
        item.statusHistory = [StatusChange(status=ItemStatus.open, at=item.timeSubmitted, by=reporter.id)]
        await item.insert(session=session)
        if item.type == ItemType.found:
            await ItemSecret(itemId=item.id, verification=secret_questions, serialNumberHash=serial_hash).insert(
                session=session
            )
        await audit_service.log(
            reporter.id,
            "item.create",
            "items",
            item.id,
            # Never log answers or the serial number.
            data.model_dump(mode="json", exclude={"verification", "serialNumber"})
            | {"questions": len(secret_questions)},
            session=session,
        )
        return item

    item = await run_in_transaction(txn)
    # Matching runs before the response is returned (§4.3); it may move the
    # item to "matched", so the item is reloaded.
    if await matching_service.on_item_saved(item):
        item = await get_item(item.id)
    return item


# ---------------------------------------------------------------- search


async def search(
    user: User | None,
    *,
    type: ItemType | None = None,
    category: str | None = None,
    building: str | None = None,
    status: ItemStatus | None = None,
    q: str | None = None,
    date_from=None,
    date_to=None,
    mine: bool = False,
    page: int = 1,
    page_size: int = 20,
) -> ItemPage:
    """Filters are built only from these whitelisted parameters (§5.3)."""
    query: dict[str, Any] = {}

    if mine:
        if user is None:
            raise Forbidden("Log in to see your reports")
        query["reporterId"] = user.id
    elif not is_staff(user):
        # Public search: open/matched found items only.
        if type == ItemType.lost:
            raise Forbidden("Lost reports are private")
        type = ItemType.found
        if status is not None and status not in VISIBLE:
            return ItemPage(items=[], total=0, page=page, pageSize=page_size)
        query["status"] = {"$in": [s.value for s in VISIBLE]}

    if type is not None:
        query["type"] = type.value
    if status is not None:
        query["status"] = status.value
    if category:
        query["category"] = category
    if building:
        query["location.building"] = building
    if date_from or date_to:
        query["date"] = {}
        if date_from:
            query["date"]["$gte"] = midnight_utc(date_from)
        if date_to:
            query["date"]["$lte"] = midnight_utc(date_to)
    if q and q.strip():
        query["$text"] = {"$search": q.strip()}

    total = await Item.find(query).count()
    items = await Item.find(query).sort("-date", "-timeSubmitted").skip((page - 1) * page_size).limit(page_size).to_list()
    return ItemPage(items=[to_view(i, user) for i in items], total=total, page=page, pageSize=page_size)


# ------------------------------------------------------------------ edit


def _check_can_edit(item: Item, user: User) -> None:
    if not has_full_access(item, user):
        raise Forbidden("Only the reporter or an officer can change this item")
    if item.status in (ItemStatus.returned, ItemStatus.archived):
        raise Conflict(f"A {item.status.value} item cannot be changed")
    if item.status not in VISIBLE and not is_staff(user):
        raise Conflict(f"A {item.status.value} item can only be changed by an officer")


async def update(item_id: PydanticObjectId, data: ItemUpdate, user: User) -> Item:
    changes = data.model_dump(exclude_unset=True, exclude={"version"})
    if "date" in changes and changes["date"] is not None:
        changes["date"] = midnight_utc(changes["date"])
    for required in ("title", "category", "location", "date", "attributes"):
        if required in changes and changes[required] is None:
            raise InvalidInput(f"{required} cannot be empty")

    async def txn(session: AsyncClientSession) -> Item:
        item = await get_item(item_id, session)
        _check_can_edit(item, user)
        # Optimistic concurrency: a concurrent save changes the version (and,
        # inside the snapshot transaction, causes a retry that lands here).
        if item.version != data.version:
            raise Conflict("The item was changed by someone else; reload and try again")
        if not changes:
            return item
        if item.type == ItemType.lost and changes.get("heldAt"):
            raise InvalidInput("Only found items have heldAt")
        if "category" in changes:
            await _check_category(changes["category"], session)
        try:
            # Re-runs every model rule, e.g. date/approxTime not after timeSubmitted.
            merged = Item.model_validate(item.model_dump() | changes)
        except ValidationError as exc:
            raise InvalidInput(exc.errors()[0]["msg"].removeprefix("Value error, ")) from None
        new_values = {key: getattr(merged, key) for key in changes} | {"version": item.version + 1}
        await item.set(new_values, session=session)
        await audit_service.log(
            user.id, "item.update", "items", item.id, data.model_dump(mode="json", exclude_unset=True),
            session=session,
        )
        return item

    item = await run_in_transaction(txn)
    if changes.keys() & MATCH_FIELDS and await matching_service.on_item_saved(item):
        item = await get_item(item.id)
    return item


async def _delete_secret(item_id: PydanticObjectId, session: AsyncClientSession) -> bool:
    """Archiving is final (no way back to open), so nobody can claim the item
    again: its verification answers and serial number hash are deleted in the
    same transaction (§4.1 itemSecrets "Delete"). True if a lost/found item had one."""
    result = await ItemSecret.get_pymongo_collection().delete_one({"itemId": item_id}, session=session)
    return result.deleted_count == 1


async def archive(item_id: PydanticObjectId, user: User, note: str | None = None) -> Item:
    """Reporter withdraws the report, or an officer archives it (open/matched -> archived)."""

    async def txn(session: AsyncClientSession) -> Item:
        item = await get_item(item_id, session)
        if not has_full_access(item, user):
            raise Forbidden("Only the reporter or an officer can withdraw this item")
        previous = item.status
        if previous not in VISIBLE:
            raise Conflict(f"A {previous.value} item cannot be withdrawn")
        change = StatusChange(status=ItemStatus.archived, by=user.id, note=note)
        await item.update(
            {
                "$set": {"status": ItemStatus.archived.value},
                "$push": {"statusHistory": change.model_dump()},
                "$inc": {"version": 1},
            },
            session=session,
        )
        deleted = await _delete_secret(item.id, session)
        await audit_service.log(
            user.id, "item.archive", "items", item.id,
            {"from": previous.value, "note": note, "secretDeleted": deleted}, session=session,
        )
        return await get_item(item_id, session)

    return await run_in_transaction(txn)


# ------------------------------------------------------------ archive job
# Added by Abdullah (M4, §4.5) for the daily scheduler in main.py.

STALE_AFTER_DAYS = 60
ARCHIVE_BATCH = 200


async def archive_stale(now: datetime | None = None) -> int:
    """Archive open/matched items whose date is more than 60 days ago. Returns how many.

    Safe to run twice: the filter only takes open/matched items, and each
    update repeats the status it read, so an item archived by a parallel
    run (or changed by a user meanwhile) is skipped, not archived twice.
    Items with a claim still under review (pending/locked) are left alone,
    so an officer's decision on them is not pulled out from under them.
    Uses the status_date index. Each batch is one transaction: every
    item's change and its audit entry (actor None = system) commit together.
    """
    cutoff = (now or utcnow()) - timedelta(days=STALE_AFTER_DAYS)
    stale = {"status": {"$in": [s.value for s in VISIBLE]}, "date": {"$lt": cutoff}}
    skipped: list[PydanticObjectId] = []  # changed by someone else between read and update
    total = 0

    async def txn(session: AsyncClientSession) -> tuple[int, list[PydanticObjectId] | None]:
        # Retried as a whole on transient errors, so it keeps no state of its own.
        in_review = await Claim.get_pymongo_collection().distinct(
            "itemId", {"status": {"$in": [ClaimStatus.pending.value, ClaimStatus.locked.value]}}, session=session
        )
        batch = await Item.get_pymongo_collection().find(
            {**stale, "_id": {"$nin": in_review + skipped}}, {"_id": 1, "status": 1}, session=session
        ).limit(ARCHIVE_BATCH).to_list()
        archived, lost_race = 0, []
        for doc in batch:
            change = StatusChange(status=ItemStatus.archived, by=None,
                                  note=f"Archived automatically after {STALE_AFTER_DAYS} days")
            result = await Item.get_pymongo_collection().update_one(
                {"_id": doc["_id"], "status": doc["status"]},
                {"$set": {"status": ItemStatus.archived.value},
                 "$push": {"statusHistory": change.model_dump()},
                 "$inc": {"version": 1}},
                session=session,
            )
            if result.modified_count == 0:
                lost_race.append(doc["_id"])
                continue
            deleted = await _delete_secret(doc["_id"], session)
            await audit_service.log(None, "item.archive_stale", "items", doc["_id"],
                                    {"from": doc["status"], "olderThanDays": STALE_AFTER_DAYS,
                                     "secretDeleted": deleted}, session=session)
            archived += 1
        return archived, lost_race if batch else None

    while True:
        archived, lost_race = await run_in_transaction(txn)
        if lost_race is None:  # nothing left to archive
            return total
        total += archived
        skipped.extend(lost_race)
