import json
from typing import Any, Dict, List

import httpx
import pytest
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.session import normalize_database_url
from app.models.change import Change
from app.models.competitor import Competitor
from app.models.snapshot import Snapshot
from app.models.tracked_page import TrackedPage
from app.models.user import User
from app.services.ai_analyzer import analyze_change
from app.services.extractor import hash_text
from app.services.object_storage import ObjectStorageService


def test_sqlite_is_strictly_forbidden() -> None:
    with pytest.raises(ValidationError, match="SQLite is strictly disabled"):
        Settings(database_url="sqlite:///./forbidden.db")

    with pytest.raises(ValueError, match="SQLite is strictly disabled"):
        normalize_database_url("sqlite:///./forbidden.db")

    normalized, connect_args = normalize_database_url(
        "mysql://user:pass@gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000/signaldesk"
    )
    assert normalized.startswith("mysql+pymysql://")
    assert "ssl" in connect_args


def test_upstash_redis_url_resolution() -> None:
    cfg = Settings(
        database_url="mysql+pymysql://u:p@localhost:3306/signaldesk_test",
        upstash_redis_rest_url="https://hot-snail-200265.upstash.io",
        upstash_redis_rest_token="tok_123",
    )
    assert cfg.resolved_redis_url() == "rediss://default:tok_123@hot-snail-200265.upstash.io:6379"


def test_groq_ai_analyzer_uses_openai_compatible_endpoint(db_session: Session) -> None:
    user = User(email="groq@example.com", hashed_password="x", full_name="Groq Tester")
    db_session.add(user)
    db_session.flush()
    comp = Competitor(user_id=user.id, name="GroqCo", domain="groqco.example")
    db_session.add(comp)
    db_session.flush()
    page = TrackedPage(
        user_id=user.id,
        competitor_id=comp.id,
        url="https://groqco.example/pricing",
        page_type="pricing",
    )
    db_session.add(page)
    db_session.flush()
    s1 = Snapshot(
        user_id=user.id,
        tracked_page_id=page.id,
        content_text="Team $19/mo",
        content_hash=hash_text("Team $19/mo"),
    )
    s2 = Snapshot(
        user_id=user.id,
        tracked_page_id=page.id,
        content_text="Team $39/mo",
        content_hash=hash_text("Team $39/mo"),
    )
    db_session.add_all([s1, s2])
    db_session.flush()
    change = Change(
        user_id=user.id,
        tracked_page_id=page.id,
        previous_snapshot_id=s1.id,
        current_snapshot_id=s2.id,
        diff_text="- Team $19/mo\n+ Team $39/mo",
        added_text="Team $39/mo",
        removed_text="Team $19/mo",
    )
    db_session.add(change)
    db_session.commit()
    db_session.refresh(change)

    captured: List[Dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(
            {
                "url": str(request.url),
                "auth": request.headers.get("authorization"),
                "body": json.loads(request.content.decode("utf-8")),
            }
        )
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "summary": "Team plan increased to $39/mo.",
                                    "category": "pricing",
                                    "importance": "high",
                                    "evidence_quote": "Team $39/mo",
                                }
                            )
                        }
                    }
                ]
            },
        )

    cfg = Settings(
        database_url="mysql+pymysql://u:p@localhost:3306/signaldesk_test",
        groq_api_key="gsk_test_key",
        groq_base_url="https://api.groq.com/openai/v1",
        groq_primary_model="openai/gpt-oss-120b",
        groq_secondary_model="openai/gpt-oss-20b",
    )

    import asyncio

    async def _run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await analyze_change(db_session, change, settings=cfg, http_client=client)

    insight = asyncio.run(_run())
    assert insight.analysis_status == "analyzed"
    assert insight.is_verified is True
    assert insight.model_used == "openai/gpt-oss-120b"
    assert captured[0]["url"] == "https://api.groq.com/openai/v1/chat/completions"
    assert captured[0]["auth"] == "Bearer gsk_test_key"


def test_cloudinary_storage_upload_and_download(monkeypatch) -> None:
    cfg = Settings(
        database_url="mysql+pymysql://u:p@localhost:3306/signaldesk_test",
        cloudinary_cloud_name="demo_cloud",
        cloudinary_api_key="12345",
        cloudinary_api_secret="sec_abc",
    )
    svc = ObjectStorageService(cfg)
    assert svc.is_configured is True
    assert svc.is_cloudinary_configured is True

    def fake_upload(file_obj, **kwargs):
        assert kwargs["public_id"] == "signaldesk/reports/user_1/r.pdf"
        assert kwargs["resource_type"] == "raw"
        return {"secure_url": "https://res.cloudinary.com/demo_cloud/raw/upload/r.pdf"}

    monkeypatch.setattr("app.services.object_storage.cloudinary.uploader.upload", fake_upload)
    url = svc.put_bytes("reports/user_1/r.pdf", b"%PDF-1.4", content_type="application/pdf")
    assert url == "https://res.cloudinary.com/demo_cloud/raw/upload/r.pdf"


