"""Statistics reports (§4.5). Owner: Abdullah. Officers and admins only."""

from datetime import UTC, datetime
from datetime import date as Date

from fastapi import APIRouter

from ..deps import OfficerUser
from ..schemas.stats import Statistics
from ..services import stats_service

router = APIRouter(prefix="/api/stats", tags=["statistics"])


@router.get("", response_model=Statistics,
            summary="Items per category per month, return rate, busiest buildings, reporting delay (officer)")
async def get_statistics(officer: OfficerUser, dateFrom: Date | None = None, dateTo: Date | None = None) -> Statistics:
    """By the item's date, both ends included. Default: the last 12 calendar months."""
    return await stats_service.statistics(dateFrom, dateTo, today=datetime.now(UTC).date())
