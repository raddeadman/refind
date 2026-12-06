"""User administration (§5.1, §6.1 "Manage users & roles"). Owner: Abdullah. Admin only."""

from typing import Annotated

from beanie import PydanticObjectId
from fastapi import APIRouter, Query

from ..deps import AdminUser
from ..models.common import Role, UserStatus
from ..schemas.user import AccountStatusUpdate, RoleUpdate, UserOut, UserPage
from ..services import user_admin_service

router = APIRouter(prefix="/api/users", tags=["users"])

PageSize = Annotated[int, Query(ge=1, le=50)]
Page = Annotated[int, Query(ge=1)]


@router.get("", response_model=UserPage, summary="List and search users (admin)")
async def list_users(admin: AdminUser, q: Annotated[str | None, Query(max_length=100)] = None,
                     role: Role | None = None, status: UserStatus | None = None,
                     page: Page = 1, pageSize: PageSize = 20) -> UserPage:
    return await user_admin_service.list_users(q=q, role=role, status=status, page=page, page_size=pageSize)


@router.patch("/{user_id}/role", response_model=UserOut, summary="Change a user's role (admin, not yourself)")
async def change_user_role(user_id: PydanticObjectId, data: RoleUpdate, admin: AdminUser) -> UserOut:
    return await user_admin_service.change_role(user_id, data.role, data.currentRole, admin)


@router.patch("/{user_id}/status", response_model=UserOut, summary="Disable or enable an account (admin, not yourself)")
async def set_user_status(user_id: PydanticObjectId, data: AccountStatusUpdate, admin: AdminUser) -> UserOut:
    return await user_admin_service.set_status(user_id, data.status, data.currentStatus, admin)
