from sqlalchemy.orm import Session

from app.models.change import Change
from app.models.competitor import Competitor
from app.models.snapshot import Snapshot
from app.models.tracked_page import TrackedPage
from app.models.user import User
from app.services.change_detector import compute_meaningful_diff, detect_change_for_snapshot
from app.services.extractor import hash_text


def _seed_page(db: Session) -> TrackedPage:
    user = User(email="diff@example.com", hashed_password="x")
    db.add(user)
    db.flush()
    comp = Competitor(user_id=user.id, name="DiffCo")
    db.add(comp)
    db.flush()
    page = TrackedPage(user_id=user.id, competitor_id=comp.id, url="https://diffco.example/pricing")
    db.add(page)
    db.commit()
    db.refresh(page)
    return page


def _make_snapshot(db: Session, page: TrackedPage, text: str) -> Snapshot:
    snap = Snapshot(
        user_id=page.user_id,
        tracked_page_id=page.id,
        content_text=text,
        content_hash=hash_text(text),
        http_status=200,
        fetch_method="httpx",
    )
    db.add(snap)
    db.commit()
    db.refresh(snap)
    return snap


def test_unchanged_and_noise_only_pages_create_no_change(db_session: Session) -> None:
    page = _seed_page(db_session)
    base_text = (
        "Pro Plan: $29/mo\n"
        "Last updated Dec 14, 2026 10:15 AM UTC\n"
        "Updated 5 minutes ago\n"
        "Copyright 2025 DiffCo"
    )
    snap1 = _make_snapshot(db_session, page, base_text)

    # First snapshot (no previous) creates nothing
    assert detect_change_for_snapshot(db_session, None, snap1) is None

    # Identical content hash creates nothing
    snap2 = _make_snapshot(db_session, page, base_text)
    assert detect_change_for_snapshot(db_session, snap1, snap2) is None

    # Different whitespace + dates + relative timestamp + copyright year creates nothing
    noisy_text = (
        "  Pro   Plan:   $29/mo \n\n"
        "Last updated Jan 02, 2027 04:45 PM UTC\n"
        "Updated 12 hours ago\n"
        "Copyright 2025-2027 DiffCo\n"
    )
    snap3 = _make_snapshot(db_session, page, noisy_text)
    assert snap3.content_hash != snap1.content_hash
    assert detect_change_for_snapshot(db_session, snap1, snap3) is None
    assert db_session.query(Change).count() == 0


def test_meaningful_price_edit_creates_one_change(db_session: Session) -> None:
    page = _seed_page(db_session)
    snap1 = _make_snapshot(
        db_session,
        page,
        "Starter Plan: $19/mo\nPro Plan: $29/mo\nLast updated 2026-12-14",
    )
    snap2 = _make_snapshot(
        db_session,
        page,
        "Starter Plan: $19/mo\nPro Plan: $49/mo\nEnterprise SSO included\nLast updated 2026-12-15",
    )

    change = detect_change_for_snapshot(db_session, snap1, snap2)
    assert change is not None
    assert change.removed_text == "Pro Plan: $29/mo"
    assert "Pro Plan: $49/mo" in (change.added_text or "")
    assert "Enterprise SSO included" in (change.added_text or "")
    assert "2026-12-15" not in (change.added_text or "")

    # Calling again for same current_snapshot is idempotent
    same_change = detect_change_for_snapshot(db_session, snap1, snap2)
    assert same_change is not None
    assert same_change.id == change.id
    assert db_session.query(Change).count() == 1


def test_compute_meaningful_diff_preserves_price_with_inline_date() -> None:
    res = compute_meaningful_diff(
        "Effective Dec 14, 2026: Pro is $29/mo",
        "Effective Dec 15, 2026: Pro is $39/mo",
    )
    assert res is not None
    assert "$29/mo" in res.removed_text
    assert "$39/mo" in res.added_text
