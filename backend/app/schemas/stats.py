"""Statistics report (§4.5): officer/admin only, read-only."""

from datetime import date as Date

from pydantic import BaseModel, Field


class CategoryMonth(BaseModel):
    month: str = Field(examples=["2026-11"])
    category: str
    lost: int
    found: int


class ReturnRateMonth(BaseModel):
    month: str
    found: int
    returned: int
    rate: float = Field(description="returned / found, 0 to 1")


class ReturnRate(BaseModel):
    found: int
    returned: int
    rate: float = Field(description="returned / found, 0 to 1")
    byMonth: list[ReturnRateMonth]


class BuildingCount(BaseModel):
    building: str
    lost: int


class DelayBucket(BaseModel):
    label: str
    minDays: int
    maxDays: int | None = Field(description="Exclusive; null for the last bucket")
    lost: int
    found: int


class Statistics(BaseModel):
    dateFrom: Date
    dateTo: Date
    itemsPerCategoryMonth: list[CategoryMonth]
    returnRate: ReturnRate
    busiestBuildings: list[BuildingCount] = Field(description="Lost reports per building, top 10")
    reportingDelay: list[DelayBucket] = Field(description="Days from the item's date to its report")
