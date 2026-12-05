"""Statistics reports for officers and admins (§4.5). Owner: Abdullah.

Four read-only aggregation pipelines over items, each starting with a
$match on type and date so it can use an index (checked with explain() in
tests/test_statistics.py and scripts/explain_stats.py):

  items per category per month   type_category_status_date, covered (no FETCH)
  return rate (returned / found) type_category_status_date, covered
  busiest buildings (lost)       type_category_status_date, then FETCH
  reporting delay ($bucket)      type_category_status_date, then FETCH

The pipeline builders are plain functions so the explain script and the
tests run exactly what the endpoint runs.
"""

from datetime import date as Date
from datetime import datetime, timedelta
from typing import Any

from ..errors import InvalidInput
from ..models import Item
from ..models.common import ItemStatus, ItemType
from ..schemas.item import midnight_utc
from ..schemas.stats import (
    BuildingCount,
    CategoryMonth,
    DelayBucket,
    ReturnRate,
    ReturnRateMonth,
    Statistics,
)

DAY_MS = 24 * 3600 * 1000
BUSIEST_LIMIT = 10
# Reporting delay buckets in whole days between the day it happened and
# submission: [0,1) same day, [1,2) next day, [2,4), [4,8), [8,31), 31+.
DELAY_BOUNDARIES = [0, 1, 2, 4, 8, 31]
DELAY_LABELS = ["Same day", "Next day", "2–3 days", "4–7 days", "8–30 days", "More than 30 days"]
MAX_RANGE_DAYS = 3 * 366


def default_range(today: Date) -> tuple[Date, Date]:
    """The last 12 calendar months, this one included."""
    first = today.replace(day=1)
    year, month = (first.year, first.month - 11) if first.month > 11 else (first.year - 1, first.month + 1)
    return first.replace(year=year, month=month), today


def _range(date_from: Date, date_to: Date) -> dict[str, datetime]:
    # `date` is stored as midnight UTC, so dateTo is included by taking < the next midnight.
    return {"$gte": midnight_utc(date_from), "$lt": midnight_utc(date_to) + timedelta(days=1)}


def _count_if(field: str, value: str) -> dict:
    return {"$sum": {"$cond": [{"$eq": [f"${field}", value]}, 1, 0]}}


MONTH = {"$dateToString": {"format": "%Y-%m", "date": "$date"}}
BOTH_TYPES = {"$in": [ItemType.lost.value, ItemType.found.value]}


def category_month_pipeline(date_from: Date, date_to: Date) -> list[dict[str, Any]]:
    return [
        {"$match": {"type": BOTH_TYPES, "date": _range(date_from, date_to)}},
        # Only indexed fields from here on, so the index alone answers it.
        {"$project": {"_id": 0, "type": 1, "category": 1, "date": 1}},
        {"$group": {"_id": {"month": MONTH, "category": "$category"},
                    "lost": _count_if("type", ItemType.lost.value),
                    "found": _count_if("type", ItemType.found.value)}},
        {"$sort": {"_id.month": 1, "_id.category": 1}},
    ]


def return_rate_pipeline(date_from: Date, date_to: Date) -> list[dict[str, Any]]:
    return [
        {"$match": {"type": ItemType.found.value, "date": _range(date_from, date_to)}},
        {"$project": {"_id": 0, "status": 1, "date": 1}},
        {"$group": {"_id": MONTH, "found": {"$sum": 1}, "returned": _count_if("status", ItemStatus.returned.value)}},
        {"$sort": {"_id": 1}},
    ]


def busiest_buildings_pipeline(date_from: Date, date_to: Date) -> list[dict[str, Any]]:
    return [
        {"$match": {"type": ItemType.lost.value, "date": _range(date_from, date_to)}},
        {"$group": {"_id": "$location.building", "lost": {"$sum": 1}}},
        {"$sort": {"lost": -1, "_id": 1}},
        {"$limit": BUSIEST_LIMIT},
    ]


def reporting_delay_pipeline(date_from: Date, date_to: Date) -> list[dict[str, Any]]:
    return [
        {"$match": {"type": BOTH_TYPES, "date": _range(date_from, date_to)}},
        # Whole days from the day it happened to the report; never below 0
        # (a report a few minutes "early" within the allowed clock skew).
        {"$project": {"_id": 0, "type": 1, "days": {
            "$max": [0, {"$floor": {"$divide": [{"$subtract": ["$timeSubmitted", "$date"]}, DAY_MS]}}]}}},
        {"$bucket": {"groupBy": "$days", "boundaries": DELAY_BOUNDARIES, "default": "more",
                     "output": {"lost": _count_if("type", ItemType.lost.value),
                                "found": _count_if("type", ItemType.found.value)}}},
    ]


async def _run(pipeline: list[dict[str, Any]]) -> list[dict[str, Any]]:
    cursor = await Item.get_pymongo_collection().aggregate(pipeline)
    return await cursor.to_list()


async def statistics(date_from: Date | None, date_to: Date | None, today: Date) -> Statistics:
    default_from, default_to = default_range(today)
    date_from, date_to = date_from or default_from, date_to or default_to
    if date_from > date_to:
        raise InvalidInput("dateFrom must be on or before dateTo")
    if (date_to - date_from).days > MAX_RANGE_DAYS:
        raise InvalidInput("The range can be at most 3 years")

    per_category = [
        CategoryMonth(month=r["_id"]["month"], category=r["_id"]["category"], lost=r["lost"], found=r["found"])
        for r in await _run(category_month_pipeline(date_from, date_to))
    ]

    months = [ReturnRateMonth(month=r["_id"], found=r["found"], returned=r["returned"],
                              rate=_rate(r["returned"], r["found"]))
              for r in await _run(return_rate_pipeline(date_from, date_to))]
    found, returned = sum(m.found for m in months), sum(m.returned for m in months)

    buildings = [BuildingCount(building=r["_id"], lost=r["lost"])
                 for r in await _run(busiest_buildings_pipeline(date_from, date_to))]

    # $bucket leaves out empty buckets; show every bucket, in order.
    counts = {r["_id"]: r for r in await _run(reporting_delay_pipeline(date_from, date_to))}
    lows = DELAY_BOUNDARIES[:-1] + ["more"]
    highs: list[int | None] = DELAY_BOUNDARIES[1:] + [None]
    delay = [
        DelayBucket(label=label, minDays=DELAY_BOUNDARIES[min(i, len(DELAY_BOUNDARIES) - 1)],
                    maxDays=highs[i], lost=counts.get(low, {}).get("lost", 0),
                    found=counts.get(low, {}).get("found", 0))
        for i, (low, label) in enumerate(zip(lows, DELAY_LABELS, strict=True))
    ]

    return Statistics(
        dateFrom=date_from, dateTo=date_to, itemsPerCategoryMonth=per_category,
        returnRate=ReturnRate(found=found, returned=returned, rate=_rate(returned, found), byMonth=months),
        busiestBuildings=buildings, reportingDelay=delay,
    )


def _rate(returned: int, found: int) -> float:
    return round(returned / found, 4) if found else 0.0
