"""Temporal research-workflow integration (feature-flagged, off by default).

These tests prove: the workflow/activities import and run as plain
functions, the API is safely disabled when TEMPORAL_ENABLED=false
(the default), and Celery can be pointed at RabbitMQ purely via env
config — no Temporal server required.
"""

import asyncio

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.services.research_activities import (
    collect_sources,
    generate_findings,
    understand_objective,
)


def _auth_headers(client: TestClient) -> dict:
    res = client.post(
        "/api/auth/register",
        json={
            "email": "temporal@example.com",
            "password": "SuperSecurePassword1!",
            "full_name": "Temporal Founder",
        },
    )
    assert res.status_code == 201
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_temporal_disabled_by_default(monkeypatch) -> None:
    monkeypatch.setenv("TEMPORAL_ENABLED", "false")
    settings = Settings()
    assert settings.temporal_enabled is False
    assert settings.temporal_task_queue == "signaldesk-research"


def test_research_workflow_endpoints_503_when_disabled(client: TestClient) -> None:
    headers = _auth_headers(client)
    # Even with a workflow_id shaped like the caller's, disabled => 503.
    start = client.post(
        "/api/research/workflows",
        json={"inputs": {"topic": "Invoicing tools"}},
        headers=headers,
    )
    assert start.status_code == 503
    status_res = client.get("/api/research/workflows/research-1-abc", headers=headers)
    assert status_res.status_code == 503
    # The UI asks this first so it can skip the workflow call without a 503.
    flag = client.get("/api/research/status", headers=headers)
    assert flag.status_code == 200
    assert flag.json() == {"temporal_enabled": False}


def test_research_workflow_endpoints_require_auth(client: TestClient) -> None:
    res = client.post("/api/research/workflows", json={"inputs": {}})
    assert res.status_code == 401


def test_collect_sources_validates_and_rejects_private_urls() -> None:
    result = asyncio.run(
        collect_sources(
            {
                "sourceUrls": "https://93.184.216.34/pricing\n"
                "http://127.0.0.1/admin\n"
                "http://169.254.169.254/latest/meta-data/"
            }
        )
    )
    accepted = [s["url"] for s in result["sources"]]
    assert any("93.184.216.34" in u for u in accepted)
    rejected_urls = {r["url"] for r in result["rejected"]}
    assert "http://127.0.0.1/admin" in rejected_urls
    assert "http://169.254.169.254/latest/meta-data/" in rejected_urls


def test_activity_pipeline_produces_findings() -> None:
    inputs = {
        "topic": "Late payments for freelancers",
        "startupName": "SignalDesk AI",
        "industry": "Fintech",
        "targetLocation": "India",
        "targetAudience": "Solo freelancers",
        "objective": "Find invoicing pain points freelancers complain about",
        "instructions": "Focus on pricing and reminders",
        "sourceUrls": "https://93.184.216.34/pricing",
    }
    understood = asyncio.run(understand_objective(inputs))
    assert understood["industry"] == "Fintech"

    collected = asyncio.run(collect_sources(inputs))
    generated = asyncio.run(
        generate_findings(
            {
                "understood": understood,
                "collected": collected,
                "analysis": {"themes": [{"theme": "late", "mentions": 3}]},
                "trends": {"trends": ["Pricing changes are frequent"]},
                "problems": {"problems": [{"theme": "late", "mentions": 3}]},
                "opportunities": {
                    "opportunities": [
                        {"title": "Automated polite reminders", "why": "late payments", "uncertainty": "validate"}
                    ]
                },
            }
        )
    )
    assert generated["findings"]
    assert "Late payments for freelancers" in generated["output"]
    assert "LIMITATIONS" in generated["output"]


def test_workflow_and_worker_modules_import() -> None:
    import pytest

    pytest.importorskip("temporalio.workflow")
    from app.workflows.research import ResearchAgentWorkflow
    from app.workflows.worker import main  # noqa: F401

    assert ResearchAgentWorkflow is not None


def test_celery_broker_can_point_at_rabbitmq_via_env() -> None:
    settings = Settings(celery_broker_url="amqp://signaldesk:secret@rabbitmq:5672//")
    assert settings.resolved_celery_broker_url().startswith("amqp://")
