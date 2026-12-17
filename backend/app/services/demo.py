"""The shared read-only demo account behind "Try the demo".

Judges can open the app without signing up. The account has an unusable
password (it can only be entered through /api/auth/demo) and ``is_demo``
blocks every write. Phase 5 seeds it with a finished, reviewed analysis.
"""

import secrets

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models.project import Project
from app.models.user import User

DEMO_EMAIL = "demo@signaldesk.app"
DEMO_NAME = "Demo Founder"
DEMO_PROJECT_NAME = "TheraNote (demo)"


def get_or_create_demo_user(db: Session) -> User:
    user = db.scalar(select(User).where(User.email == DEMO_EMAIL))
    if user is None:
        user = User(
            email=DEMO_EMAIL,
            full_name=DEMO_NAME,
            hashed_password=hash_password(secrets.token_urlsafe(32)),
            is_demo=True,
        )
        db.add(user)
        db.flush()
    elif not user.is_demo:
        user.is_demo = True

    has_project = db.scalar(select(Project.id).where(Project.user_id == user.id).limit(1))
    if has_project is None:
        db.add(Project(user_id=user.id, name=DEMO_PROJECT_NAME, status="active"))
    db.commit()
    db.refresh(user)
    return user
