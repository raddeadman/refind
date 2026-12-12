"""Statistics reports (§4.5): GET /api/stats, officers and admins only."""

from datetime import UTC, date, datetime, timedelta

import pytest

from app import db
from app.models import Category, Item
from app.models.common import ItemStatus, Role, UserStatus
from app.services import stats_service

from .conftest import auth

URL = "/api/stats?dateFrom=2026-09-01&dateTo=2026-11-30"


async def add(reporter, *, type="lost", category="wallets", day=date(2026, 10, 10), building="Library",
              status=ItemStatus.open, delay=timedelta(hours=5)):
    at = datetime.combine(day, datetime.min.time(), tzinfo=UTC)
    return await Item(type=type, title="Thing", category=category, location={"building": building}, date=at,
                      timeSubmitted=at + delay, reporterId=reporter.id, status=status).insert()


@pytest.fixture
async def data(make_user):
    for code in ("wallets", "phones"):
        await Category(code=code, name=code.title()).insert()
    u = await make_user()
    # October: 2 lost wallets (Library), 1 lost phone (Building A), 3 found wallets (1 returned)
    await add(u, delay=timedelta(hours=2))
    await add(u, delay=timedelta(days=1, hours=3))
    await add(u, category="phones", building="Building A", delay=timedelta(days=3))
    await add(u, type="found", delay=timedelta(hours=1))
    await add(u, type="found", status=ItemStatus.returned, delay=timedelta(days=10))
    await add(u, type="found", status=ItemStatus.matched, delay=timedelta(days=40))
    # November: 1 lost phone (Building A) on the last day of the range, 1 found phone returned
    await add(u, category="phones", building="Building A", day=date(2026, 11, 30), delay=timedelta(minutes=5))
    await add(u, type="found", category="phones", day=date(2026, 11, 2), status=ItemStatus.returned)
    # Outside the range: ignored everywhere
    await add(u, day=date(2026, 8, 31))
    await add(u, type="found", day=date(2026, 12, 1))
    return u


@pytest.mark.parametrize(("role", "status", "code"), [
    (None, None, 401),
    (Role.user, UserStatus.active, 403),
    (Role.officer, UserStatus.unverified, 403),
    (Role.officer, UserStatus.active, 200),
    (Role.admin, UserStatus.active, 200),
])
async def test_officers_and_admins_only(client, make_user, role, status, code):
    headers = auth(await make_user(role, status)) if role else {}
    assert (await client.get("/api/stats", headers=headers)).status_code == code


async def test_report(client, make_user, data):
    officer = await make_user(Role.officer)
    body = (await client.get(URL, headers=auth(officer))).json()
    assert body["dateFrom"] == "2026-09-01" and body["dateTo"] == "2026-11-30"

    assert body["itemsPerCategoryMonth"] == [
        {"month": "2026-10", "category": "phones", "lost": 1, "found": 0},
        {"month": "2026-10", "category": "wallets", "lost": 2, "found": 3},
        {"month": "2026-11", "category": "phones", "lost": 1, "found": 1},
    ]

    rate = body["returnRate"]
    assert (rate["found"], rate["returned"], rate["rate"]) == (4, 2, 0.5)
    assert [(m["month"], m["found"], m["returned"], m["rate"]) for m in rate["byMonth"]] == [
        ("2026-10", 3, 1, 0.3333), ("2026-11", 1, 1, 1.0)]

    assert body["busiestBuildings"] == [{"building": "Building A", "lost": 2}, {"building": "Library", "lost": 2}]

    delay = {b["label"]: (b["minDays"], b["maxDays"], b["lost"], b["found"]) for b in body["reportingDelay"]}
    assert delay == {
        "Same day": (0, 1, 2, 2),
        "Next day": (1, 2, 1, 0),
        "2–3 days": (2, 4, 1, 0),
        "4–7 days": (4, 8, 0, 0),
        "8–30 days": (8, 31, 0, 1),
        "More than 30 days": (31, None, 0, 1),
    }


async def test_empty_range_and_bad_ranges(client, make_user):
    officer = await make_user(Role.officer)
    body = (await client.get(URL, headers=auth(officer))).json()
    assert body["itemsPerCategoryMonth"] == [] and body["busiestBuildings"] == []
    assert body["returnRate"] == {"found": 0, "returned": 0, "rate": 0.0, "byMonth": []}
    assert len(body["reportingDelay"]) == 6 and all(b["lost"] == b["found"] == 0 for b in body["reportingDelay"])

    for query in ("dateFrom=2026-11-02&dateTo=2026-11-01", "dateFrom=2020-01-01&dateTo=2026-01-01",
                  "dateFrom=yesterday", "dateTo=2026-13-01"):
        assert (await client.get(f"/api/stats?{query}", headers=auth(officer))).status_code == 422, query


def test_default_range_is_twelve_calendar_months():
    assert stats_service.default_range(date(2026, 12, 5)) == (date(2026, 1, 1), date(2026, 12, 5))
    assert stats_service.default_range(date(2026, 11, 30)) == (date(2025, 12, 1), date(2026, 11, 30))
    assert stats_service.default_range(date(2027, 1, 15)) == (date(2026, 2, 1), date(2027, 1, 15))


def _plan(explain: dict) -> tuple[list[str], dict]:
    cursor = explain["stages"][0]["$cursor"] if "stages" in explain else explain
    plan = cursor["queryPlanner"]["winningPlan"]
    plan = plan.get("queryPlan", plan)
    stages = []
    while plan:
        stages.append(plan["stage"] + (f"({plan['indexName']})" if "indexName" in plan else ""))
        plan = plan.get("inputStage")
    return stages, cursor.get("executionStats", {})


@pytest.mark.parametrize(("name", "covered"), [
    ("category_month", True), ("return_rate", True), ("busiest_buildings", False), ("reporting_delay", False)])
async def test_pipelines_use_the_index(data, name, covered):
    pipeline = getattr(stats_service, f"{name}_pipeline")(date(2026, 9, 1), date(2026, 11, 30))
    explain = await db.get_db().command(
        "explain", {"aggregate": "items", "pipeline": pipeline, "cursor": {}}, verbosity="executionStats")
    stages, stats = _plan(explain)
    assert "IXSCAN(type_category_status_date)" in stages and "COLLSCAN" not in stages, stages
    # Covered pipelines read only the index; the others fetch just the items in the range.
    # Compare with the matching items, not nReturned: on MongoDB 7.0 $group runs in the
    # query engine (SBE), so nReturned counts groups rather than documents.
    matching = await db.get_db()["items"].count_documents(pipeline[0]["$match"])
    assert matching > 0
    assert stats["totalDocsExamined"] == (0 if covered else matching), stages
