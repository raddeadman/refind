"""My profile (§4.1 users: "Edit profile"). Owner: Faisal. Any signed-in user."""

from fastapi import APIRouter

from ..deps import CurrentUser
from ..schemas.user import ProfileUpdate, UserOut
from ..services import profile_service

router = APIRouter(prefix="/api/users", tags=["users"])


@router.patch("/me", response_model=UserOut, summary="Edit my own profile (name, phone, preferred contact)")
async def update_my_profile(data: ProfileUpdate, user: CurrentUser) -> UserOut:
    return await profile_service.update_profile(user, data)
