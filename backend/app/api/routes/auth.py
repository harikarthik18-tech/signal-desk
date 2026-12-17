from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_writable_user
from app.core import throttle
from app.core.logging import get_logger
from app.core.security import create_access_token, hash_password, verify_password
from app.db.session import get_db
from app.models.user import User
from app.schemas.auth import (
    PasswordChangeRequest,
    TokenResponse,
    UserLoginRequest,
    UserRegisterRequest,
    UserResponse,
    UserUpdateRequest,
)
from app.services.demo import DEMO_EMAIL, get_or_create_demo_user

router = APIRouter(prefix="/api/auth", tags=["auth"])
logger = get_logger(__name__)


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _token_response(user: User) -> TokenResponse:
    return TokenResponse(
        access_token=create_access_token(subject=str(user.id)),
        user=UserResponse.model_validate(user),
    )


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register_user(
    payload: UserRegisterRequest,
    db: Session = Depends(get_db),
) -> TokenResponse:
    """Register a founder. The full name doubles as the organiser name on reports."""
    normalized_email = payload.email.strip().lower()
    if normalized_email == DEMO_EMAIL:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This email is reserved.")
    existing = db.scalar(select(User).where(User.email == normalized_email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = User(
        email=normalized_email,
        hashed_password=hash_password(payload.password),
        full_name=payload.full_name.strip() if payload.full_name else None,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    logger.info("User registered", extra={"user_id": user.id})
    return _token_response(user)


@router.post("/login", response_model=TokenResponse)
def login_user(
    payload: UserLoginRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> TokenResponse:
    """Authenticate a user. Repeated failures for one email+IP are throttled."""
    normalized_email = payload.email.strip().lower()
    ip = _client_ip(request)
    wait = throttle.retry_after_seconds(ip, normalized_email)
    if wait:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many attempts. Try again in {max(1, wait // 60)} minute(s).",
            headers={"Retry-After": str(wait)},
        )

    user = db.scalar(select(User).where(User.email == normalized_email))
    if user is None or user.is_demo or not verify_password(payload.password, user.hashed_password):
        throttle.record_failure(ip, normalized_email)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is inactive.",
        )

    throttle.clear(ip, normalized_email)
    logger.info("User logged in", extra={"user_id": user.id})
    return _token_response(user)


@router.post("/demo", response_model=TokenResponse)
def login_demo(db: Session = Depends(get_db)) -> TokenResponse:
    """Open the shared read-only demo account (no sign-up needed)."""
    user = get_or_create_demo_user(db)
    return _token_response(user)


@router.post("/refresh", response_model=TokenResponse)
def refresh_token(
    current_user: User = Depends(get_current_user),
) -> TokenResponse:
    """Issue a new access token for a still-valid Bearer token."""
    logger.info("Access token refreshed", extra={"user_id": current_user.id})
    return _token_response(current_user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(current_user: User = Depends(get_current_user)) -> Response:
    """Tokens are stateless; the client drops its token. Logged for the audit trail."""
    logger.info("User logged out", extra={"user_id": current_user.id})
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=UserResponse)
def read_current_user(current_user: User = Depends(get_current_user)) -> UserResponse:
    """Return the authenticated user's profile."""
    return UserResponse.model_validate(current_user)


@router.patch("/me", response_model=UserResponse)
def update_current_user(
    payload: UserUpdateRequest,
    current_user: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
) -> UserResponse:
    """Inline edit of the founder's name or email."""
    if payload.full_name is not None:
        current_user.full_name = payload.full_name.strip()
    if payload.email is not None:
        new_email = payload.email.strip().lower()
        if new_email != current_user.email:
            taken = db.scalar(select(User.id).where(User.email == new_email))
            if taken is not None or new_email == DEMO_EMAIL:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="An account with this email already exists.",
                )
            current_user.email = new_email
    db.commit()
    db.refresh(current_user)
    return UserResponse.model_validate(current_user)


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    payload: PasswordChangeRequest,
    current_user: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
) -> Response:
    if not verify_password(payload.current_password, current_user.hashed_password):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect.")
    current_user.hashed_password = hash_password(payload.new_password)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
