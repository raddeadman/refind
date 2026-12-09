from datetime import datetime
from typing import Literal

from beanie import PydanticObjectId
from pydantic import BaseModel, Field

from ..models import Profile, User
from ..models.common import Role, UserStatus
from .base import StrictModel


class UserOut(BaseModel):
    """What the API returns for a user. passwordHash, googleSub and the
    verification token are not fields here, so they can never be sent."""

    id: PydanticObjectId
    name: str
    email: str
    role: Role
    status: UserStatus
    studentId: str | None
    profile: Profile
    createdAt: datetime
    hasPassword: bool
    googleLinked: bool

    @classmethod
    def of(cls, user: User) -> "UserOut":
        return cls(
            **user.model_dump(include={"id", "name", "email", "role", "status", "studentId", "profile", "createdAt"}),
            hasPassword=user.passwordHash is not None,
            googleLinked=user.googleSub is not None,
        )


class UserPage(BaseModel):
    items: list[UserOut]
    total: int
    page: int
    pageSize: int


class RoleUpdate(StrictModel):
    """currentRole is the role the admin saw; if it changed since, the update is a 409."""

    role: Role
    currentRole: Role


class AccountStatusUpdate(StrictModel):
    """disabled blocks the account at once; active re-enables it. currentStatus as for RoleUpdate."""

    status: Literal[UserStatus.active, UserStatus.disabled]
    currentStatus: UserStatus


class ProfileUpdate(StrictModel):
    """Edit my own profile. Fields left out are unchanged; phone: null removes the
    number. Email and student ID are fixed (the handover checks the student ID)."""

    name: str | None = Field(default=None, min_length=1, max_length=100)
    phone: str | None = Field(default=None, pattern=r"^\+?[0-9 ()-]{7,20}$", examples=["+973 3312 3456"])
    preferredContact: Literal["email", "phone"] | None = None
