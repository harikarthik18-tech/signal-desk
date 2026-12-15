from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.change import Change
from app.models.insight import Insight
from app.models.review import Review
from app.models.snapshot import Snapshot
from app.models.tracked_page import TrackedPage
from app.models.user import User
from app.services.extractor import hash_text
from tests.conftest import register_user


def _seed_review_scenario(db: Session, client: TestClient, email: str) -> dict:
    headers = register_user(client, email, full_name="Founder Reviewer")
    user = db.query(User).filter(User.email == email).one()

    comp = client.post(
        "/api/competitors",
        json={"name": "RivalCloud", "domain": "rivalcloud.example"},
        headers=headers,
    ).json()
    page_ok = client.post(
        f"/api/competitors/{comp['id']}/pages",
        json={"url": "https://rivalcloud.example/pricing", "page_type": "pricing"},
        headers=headers,
    ).json()
    page_warn = client.post(
        f"/api/competitors/{comp['id']}/pages",
        json={"url": "https://rivalcloud.example/broken", "page_type": "docs"},
        headers=headers,
    ).json()

    # Mark second page with a collection warning
    warn_row = db.query(TrackedPage).filter(TrackedPage.id == page_warn["id"]).one()
    warn_row.last_status = "warning"
    warn_row.last_warning = "Fetch failed (HTTP 503); kept last good snapshot."

    s1 = Snapshot(
        user_id=user.id,
        tracked_page_id=page_ok["id"],
        content_text="Pro $29/mo",
        content_hash=hash_text("Pro $29/mo"),
    )
    s2 = Snapshot(
        user_id=user.id,
        tracked_page_id=page_ok["id"],
        content_text="Pro $49/mo",
        content_hash=hash_text("Pro $49/mo"),
    )
    db.add_all([s1, s2])
    db.flush()

    chg = Change(
        user_id=user.id,
        tracked_page_id=page_ok["id"],
        previous_snapshot_id=s1.id,
        current_snapshot_id=s2.id,
        diff_text="- Pro $29/mo\n+ Pro $49/mo",
        removed_text="Pro $29/mo",
        added_text="Pro $49/mo",
        status="pending",
    )
    db.add(chg)
    db.flush()

    ins = Insight(
        user_id=user.id,
        change_id=chg.id,
        summary="Pro plan increased from $29/mo to $49/mo.",
        category="pricing",
        importance="high",
        evidence_quote="Pro $49/mo",
        is_verified=True,
        analysis_status="analyzed",
        model_used="qwen3:4b",
    )
    db.add(ins)
    db.flush()

    rev = Review(
        user_id=user.id,
        insight_id=ins.id,
        decision="pending",
        original_ai_text=ins.summary,
    )
    db.add(rev)
    db.commit()

    return {
        "headers": headers,
        "competitor_id": comp["id"],
        "insight_id": ins.id,
        "change_id": chg.id,
    }


def test_dashboard_and_review_decisions_persist_audit_fields(
    client: TestClient, db_session: Session
) -> None:
    seeded = _seed_review_scenario(db_session, client, "founder-ui@example.com")
    headers = seeded["headers"]
    insight_id = seeded["insight_id"]

    # Dashboard reflects counts, warnings, recent changes, and 14-day activity
    dash = client.get("/api/dashboard", headers=headers)
    assert dash.status_code == 200
    d = dash.json()
    assert d["counts"]["competitors_count"] == 1
    assert d["counts"]["tracked_pages_count"] == 2
    assert d["counts"]["pending_reviews_count"] == 1
    assert d["counts"]["approved_count"] == 0
    assert d["counts"]["warnings_count"] == 1
    assert d["warnings"][0]["last_status"] == "warning"
    assert len(d["recent_changes"]) == 1
    assert len(d["activity"]) == 14

    # Review queue shows before, after, summary, quote, and source link
    queue = client.get("/api/reviews?decision=pending", headers=headers)
    assert queue.status_code == 200
    items = queue.json()
    assert len(items) == 1
    assert items[0]["before_text"] == "Pro $29/mo"
    assert items[0]["after_text"] == "Pro $49/mo"
    assert items[0]["evidence_quote"] == "Pro $49/mo"
    assert items[0]["source_url"] == "https://rivalcloud.example/pricing"
    assert items[0]["is_verified"] is True

    # Edit decision requires non-empty edited_summary
    bad_edit = client.post(
        f"/api/reviews/{insight_id}/decide",
        json={"decision": "edited", "edited_summary": "   "},
        headers=headers,
    )
    assert bad_edit.status_code == 422

    # Edit and approve preserves original_ai_text and saves reviewer + time
    edit_res = client.post(
        f"/api/reviews/{insight_id}/decide",
        json={
            "decision": "edited",
            "edited_summary": "RivalCloud raised Pro pricing by 69% to $49/mo.",
            "notes": "Verified on pricing page.",
        },
        headers=headers,
    )
    assert edit_res.status_code == 200
    edited = edit_res.json()
    assert edited["decision"] == "edited"
    assert edited["edited_summary"] == "RivalCloud raised Pro pricing by 69% to $49/mo."
    assert edited["original_ai_text"] == "Pro plan increased from $29/mo to $49/mo."
    assert edited["reviewer_name"] == "Founder Reviewer"
    assert edited["reviewed_at"] is not None

    # Approve then reject also work cleanly
    app_res = client.post(
        f"/api/reviews/{insight_id}/decide",
        json={"decision": "approved"},
        headers=headers,
    )
    assert app_res.status_code == 200
    assert app_res.json()["decision"] == "approved"
    assert app_res.json()["original_ai_text"] == "Pro plan increased from $29/mo to $49/mo."

    dash_after_approve = client.get("/api/dashboard", headers=headers).json()
    assert dash_after_approve["counts"]["approved_count"] == 1
    assert dash_after_approve["counts"]["pending_reviews_count"] == 0

    rej_res = client.post(
        f"/api/reviews/{insight_id}/decide",
        json={"decision": "rejected", "notes": "False alarm"},
        headers=headers,
    )
    assert rej_res.status_code == 200
    assert rej_res.json()["decision"] == "rejected"


def test_reviews_and_dashboard_enforce_user_isolation(
    client: TestClient, db_session: Session
) -> None:
    seeded = _seed_review_scenario(db_session, client, "owner-rev@example.com")
    other_headers = register_user(client, "other-rev@example.com", full_name="Other")

    other_dash = client.get("/api/dashboard", headers=other_headers).json()
    assert other_dash["counts"]["competitors_count"] == 0
    assert other_dash["counts"]["warnings_count"] == 0
    assert other_dash["recent_changes"] == []

    assert client.get("/api/reviews", headers=other_headers).json() == []
    assert (
        client.post(
            f"/api/reviews/{seeded['insight_id']}/decide",
            json={"decision": "approved"},
            headers=other_headers,
        ).status_code
        == 404
    )
