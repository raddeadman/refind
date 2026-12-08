"""Daily archive job: item_service.archive_stale() (§4.5)."""

import asyncio
from datetime import UTC, datetime, timedelta

from app.main import archive_stale_job, create_app
from app.models import AuditLog, Category, Claim, ClaimAnswer, Item
from app.models.common import ClaimStatus, ItemStatus, Role
from app.services import item_service

NOW = datetime(2026, 12, 5, 12, tzinfo=UTC)


def days_ago(n: int) -> datetime:
    return (NOW - timedelta(days=n)).replace(hour=0, minute=0, second=0, microsecond=0)


async def item(reporter, days: int, status: ItemStatus = ItemStatus.open, type: str = "found") -> Item:
    return await Item(type=type, title=f"Item {days}d {status.value}", category="wallets",
                      location={"building": "Library"}, date=days_ago(days), reporterId=reporter.id,
                      status=status).insert()


async def test_archives_only_old_open_and_matched(make_user):
    await Category(code="wallets", name="Wallets").insert()
    user = await make_user()
    old_open = await item(user, 61)
    old_matched = await item(user, 90, ItemStatus.matched, type="lost")
    edge = await item(user, 59)
    recent = await item(user, 5)
    old_claimed = await item(user, 100, ItemStatus.claimed)
    old_returned = await item(user, 100, ItemStatus.returned)

    assert await item_service.archive_stale(NOW) == 2

    for doc in (old_open, old_matched):
        saved = await Item.get(doc.id)
        assert saved.status == ItemStatus.archived and saved.version == doc.version + 1
        last = saved.statusHistory[-1]
        assert last.status == ItemStatus.archived and last.by is None and "60 days" in last.note
    for doc in (edge, recent, old_claimed, old_returned):
        assert (await Item.get(doc.id)).status == doc.status

    entries = await AuditLog.find(AuditLog.action == "item.archive_stale").to_list()
    assert {e.targetId for e in entries} == {old_open.id, old_matched.id}
    assert all(e.actorId is None and e.changes["olderThanDays"] == 60 for e in entries)
    assert {e.changes["from"] for e in entries} == {"open", "matched"}


async def test_running_twice_changes_nothing_the_second_time(make_user):
    await Category(code="wallets", name="Wallets").insert()
    user = await make_user()
    for d in (61, 70, 80):
        await item(user, d)
    assert await item_service.archive_stale(NOW) == 3
    assert await item_service.archive_stale(NOW) == 0
    assert await AuditLog.find(AuditLog.action == "item.archive_stale").count() == 3


async def test_parallel_runs_archive_each_item_once(make_user):
    await Category(code="wallets", name="Wallets").insert()
    user = await make_user()
    for d in range(61, 81):
        await item(user, d)
    results = await asyncio.gather(*(item_service.archive_stale(NOW) for _ in range(3)))
    assert sum(results) == 20
    assert await AuditLog.find(AuditLog.action == "item.archive_stale").count() == 20
    assert await Item.find(Item.status == ItemStatus.archived).count() == 20


async def test_more_than_one_batch(make_user, monkeypatch):
    monkeypatch.setattr(item_service, "ARCHIVE_BATCH", 3)
    await Category(code="wallets", name="Wallets").insert()
    user = await make_user()
    for d in range(61, 71):
        await item(user, d)
    assert await item_service.archive_stale(NOW) == 10
    assert await Item.find(Item.status == ItemStatus.archived).count() == 10


async def test_items_with_a_claim_under_review_are_kept(make_user):
    await Category(code="wallets", name="Wallets").insert()
    desk, owner, other = await make_user(Role.officer), await make_user(), await make_user()
    pending = await item(desk, 70, ItemStatus.matched)
    locked = await item(desk, 70, ItemStatus.matched)
    rejected = await item(desk, 70)
    answers = [ClaimAnswer(question="Name on the card?", answer="Ahmed")]
    await Claim(itemId=pending.id, claimantId=owner, answers=answers).insert()
    await Claim(itemId=locked.id, claimantId=owner, answers=answers, status=ClaimStatus.locked).insert()
    await Claim(itemId=rejected.id, claimantId=other, answers=answers, status=ClaimStatus.rejected).insert()

    assert await item_service.archive_stale(NOW) == 1
    assert (await Item.get(pending.id)).status == ItemStatus.matched
    assert (await Item.get(locked.id)).status == ItemStatus.matched
    assert (await Item.get(rejected.id)).status == ItemStatus.archived


async def test_job_logs_errors_instead_of_raising(monkeypatch, caplog):
    async def boom(now=None):
        raise RuntimeError("database down")

    monkeypatch.setattr(item_service, "archive_stale", boom)
    await archive_stale_job()  # must not raise, or the scheduler would log a crash every night
    assert "archive_stale failed" in caplog.text


async def test_scheduled_daily_at_three(monkeypatch):
    from app import main

    jobs = {}

    class FakeScheduler:
        def add_job(self, func, trigger, **kwargs):
            jobs[kwargs["id"]] = (func, trigger, kwargs)

        def start(self):
            jobs["started"] = True

        def shutdown(self, wait=True):
            jobs["stopped"] = True

    async def nothing(*args, **kwargs):
        return None

    monkeypatch.setattr(main, "AsyncIOScheduler", FakeScheduler)
    monkeypatch.setattr(main.db, "connect", nothing)
    monkeypatch.setattr(main.db, "disconnect", nothing)
    monkeypatch.setattr(main.rate_limit, "close", lambda: None)
    async with main.lifespan(create_app()):
        func, trigger, kwargs = jobs["archive_stale"]
        assert func is archive_stale_job and kwargs["max_instances"] == 1
        fields = {f.name: str(f) for f in trigger.fields}
        assert fields["hour"] == "3" and fields["minute"] == "0" and fields["day"] == "*"
        assert jobs["started"]
    assert jobs["stopped"]
