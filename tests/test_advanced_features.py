import io
from datetime import datetime, timezone

from PIL import Image
from sqlalchemy.orm import Session

from app.models.change import Change
from app.models.competitor import Competitor
from app.models.insight import Insight
from app.models.price_observation import PriceObservation
from app.models.snapshot import Snapshot
from app.models.tracked_page import TrackedPage
from app.models.user import User
from app.services.extractor import hash_text
from app.services.price_extractor import extract_prices, store_prices
from app.services.screenshot import compute_average_hash, hamming_distance
from tests.conftest import register_user


def _png_bytes(color=(255, 255, 255), size=(64, 64)):
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


def _seed_page(db: Session, email: str):
    user = User(email=email, hashed_password="x")
    db.add(user)
    db.flush()
    comp = Competitor(user_id=user.id, name="PriceCo")
    db.add(comp)
    db.flush()
    page = TrackedPage(user_id=user.id, competitor_id=comp.id, url="https://priceco.example/pricing")
    db.add(page)
    db.commit()
    db.refresh(page)
    db.refresh(comp)
    db.refresh(user)
    return user, comp, page


def test_extract_prices_and_history_endpoint(db_session: Session, client) -> None:
    headers = register_user(client, "prices@example.com")
    user = db_session.query(User).filter(User.email == "prices@example.com").one()
    comp = client.post("/api/competitors", json={"name": "PriceCo"}, headers=headers).json()
    page = client.post(
        f"/api/competitors/{comp['id']}/pages",
        json={"url": "https://priceco.example/pricing", "page_type": "pricing"},
        headers=headers,
    ).json()

    text = "Starter plan $19/mo\nPro plan: $49/mo\nEnterprise €299/mo\nSave $49/mo today"
    prices = extract_prices(text)
    amounts = {(p["label"], p["currency"], p["amount"]) for p in prices}
    assert ("Starter", "USD", 19.0) in amounts
    assert ("Pro", "USD", 49.0) in amounts
    assert ("Enterprise", "EUR", 299.0) in amounts

    snap = Snapshot(
        user_id=user.id,
        tracked_page_id=page["id"],
        content_text=text,
        content_hash=hash_text(text),
        fetched_at=datetime.now(timezone.utc),
    )
    db_session.add(snap)
    db_session.commit()
    db_session.refresh(snap)

    count = store_prices(db_session, snap, user.id, comp["id"])
    assert count >= 3
    # idempotent
    assert store_prices(db_session, snap, user.id, comp["id"]) == 0
    assert db_session.query(PriceObservation).filter_by(snapshot_id=snap.id).count() == count

    resp = client.get(f"/api/competitors/{comp['id']}/price-history", headers=headers)
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["competitor_id"] == comp["id"]
    labels = {(s["label"], s["currency"]) for s in data["series"]}
    assert ("Pro", "USD") in labels
    pro = next(s for s in data["series"] if s["label"] == "Pro")
    assert pro["points"][0]["amount"] == 49.0

    # cross-user 404
    headers2 = register_user(client, "other-prices@example.com")
    assert client.get(f"/api/competitors/{comp['id']}/price-history", headers=headers2).status_code == 404


def test_average_hash_identical_and_different() -> None:
    a = _png_bytes((255, 255, 255))
    b = _png_bytes((255, 255, 255))
    # half black half white
    buf = io.BytesIO()
    img = Image.new("RGB", (64, 64), (255, 255, 255))
    for x in range(32, 64):
        for y in range(64):
            img.putpixel((x, y), (0, 0, 0))
    img.save(buf, format="PNG")
    c = buf.getvalue()
    ha, hb, hc = compute_average_hash(a), compute_average_hash(b), compute_average_hash(c)
    assert ha is not None and len(ha) == 16
    assert hamming_distance(ha, hb) == 0
    assert hamming_distance(ha, hc) > 0


def test_screenshot_endpoint_and_cross_user(db_session: Session, client, tmp_path) -> None:
    headers = register_user(client, "shot@example.com")
    user = db_session.query(User).filter(User.email == "shot@example.com").one()
    comp = client.post("/api/competitors", json={"name": "ShotCo"}, headers=headers).json()
    page = client.post(
        f"/api/competitors/{comp['id']}/pages",
        json={"url": "https://shotco.example/", "page_type": "general"},
        headers=headers,
    ).json()
    png = tmp_path / "shot.png"
    png.write_bytes(_png_bytes())
    snap = Snapshot(
        user_id=user.id,
        tracked_page_id=page["id"],
        content_text="hello",
        content_hash=hash_text("hello"),
        screenshot_path=str(png),
        screenshot_hash=compute_average_hash(png.read_bytes()),
    )
    db_session.add(snap)
    db_session.commit()
    db_session.refresh(snap)

    resp = client.get(f"/api/snapshots/{snap.id}/screenshot", headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.headers["content-type"].startswith("image/png")
    assert resp.content[:8] == b"\x89PNG\r\n\x1a\n"

    # ?token= query auth (frontend <img>)
    token = headers["Authorization"].split()[1]
    resp2 = client.get(f"/api/snapshots/{snap.id}/screenshot?token={token}")
    assert resp2.status_code == 200

    headers2 = register_user(client, "shot2@example.com")
    assert client.get(f"/api/snapshots/{snap.id}/screenshot", headers=headers2).status_code == 404
    assert client.get("/api/snapshots/999999/screenshot", headers=headers).status_code == 404


def test_visual_change_detection(db_session: Session) -> None:
    from app.services.change_detector import detect_change_for_snapshot

    user, comp, page = _seed_page(db_session, "visual@example.com")
    white = compute_average_hash(_png_bytes((255, 255, 255)))
    buf = io.BytesIO()
    img = Image.new("RGB", (64, 64), (0, 0, 0))
    img.save(buf, format="PNG")
    black = compute_average_hash(buf.getvalue())
    # white vs black average hashes differ in many bits (mean handling: uniform images
    # all bits set due >= mean, so use contrasting half images instead if needed)
    if hamming_distance(white, black) == 0:
        # uniform images both hash to all-ones; make a half-black image
        img2 = Image.new("RGB", (64, 64), (255, 255, 255))
        for x in range(32, 64):
            for y in range(64):
                img2.putpixel((x, y), (0, 0, 0))
        b2 = io.BytesIO(); img2.save(b2, format="PNG")
        black = compute_average_hash(b2.getvalue())
    assert hamming_distance(white, black) > 10

    s1 = Snapshot(user_id=user.id, tracked_page_id=page.id, content_text="same text",
                  content_hash=hash_text("same text"), screenshot_hash=white)
    s2 = Snapshot(user_id=user.id, tracked_page_id=page.id, content_text="same text",
                  content_hash=hash_text("same text"), screenshot_hash=black)
    db_session.add_all([s1, s2]); db_session.commit(); db_session.refresh(s1); db_session.refresh(s2)
    change = detect_change_for_snapshot(db_session, s1, s2)
    assert change is not None
    ins = db_session.query(Insight).filter_by(change_id=change.id).one()
    assert ins.category == "visual"
    assert ins.importance == "medium"
    assert ins.analysis_status == "no_ai"


def _seed_digest(db_session: Session, client, email: str):
    headers = register_user(client, email)
    user = db_session.query(User).filter(User.email == email).one()
    comp = client.post("/api/competitors", json={"name": "DigestCo"}, headers=headers).json()
    page = client.post(
        f"/api/competitors/{comp['id']}/pages",
        json={"url": "https://digestco.example/pricing", "page_type": "pricing"},
        headers=headers,
    ).json()
    snaps = []
    for i, txt in enumerate(["old $10", "new $20"]):
        s = Snapshot(user_id=user.id, tracked_page_id=page["id"], content_text=txt, content_hash=hash_text(txt))
        db_session.add(s); snaps.append(s)
    db_session.flush()
    chg = Change(user_id=user.id, tracked_page_id=page["id"], previous_snapshot_id=snaps[0].id,
                 current_snapshot_id=snaps[1].id, diff_text="- old\n+ new")
    db_session.add(chg); db_session.flush()
    high = Insight(user_id=user.id, change_id=chg.id, summary="Price rose sharply", category="pricing",
                   importance="high", evidence_quote="new $20", analysis_status="analyzed")
    db_session.add(high); db_session.flush()
    chg2 = Change(user_id=user.id, tracked_page_id=page["id"], previous_snapshot_id=snaps[0].id,
                  current_snapshot_id=snaps[1].id, diff_text="minor")
    db_session.add(chg2); db_session.flush()
    low = Insight(user_id=user.id, change_id=chg2.id, summary="Minor tweak", category="other",
                  importance="low", evidence_quote="minor", analysis_status="analyzed")
    db_session.add(low)
    db_session.commit()
    return headers, user


def test_digest_preview_send_now_and_preferences(db_session: Session, client) -> None:
    headers, user = _seed_digest(db_session, client, "digest@example.com")

    preview = client.get("/api/digest/preview", headers=headers)
    assert preview.status_code == 200, preview.text
    data = preview.json()
    summaries = [i["summary"] for i in data["high_importance"]]
    assert "Price rose sharply" in summaries
    assert "Minor tweak" not in summaries

    send = client.post("/api/digest/send-now", headers=headers)
    assert send.status_code == 200, send.text
    body = send.json()
    assert body["sent_via"] == []
    assert body.get("skipped_reason")

    # private webhook rejected
    bad = client.patch(
        "/api/users/me/alert-preferences",
        json={"alert_webhook_url": "http://127.0.0.1:9000/hook"},
        headers=headers,
    )
    assert bad.status_code == 422, bad.text

    ok = client.patch(
        "/api/users/me/alert-preferences",
        json={"alert_webhook_url": "https://example.com/hook", "alert_digest_enabled": True},
        headers=headers,
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["alert_digest_enabled"] is True
    assert ok.json()["alert_webhook_url"] == "https://example.com/hook"
    db_session.refresh(user)
    assert user.alert_digest_enabled is True
    assert user.alert_webhook_url == "https://example.com/hook"
