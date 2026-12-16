"""Research Agent workflow endpoints (Temporal, feature-flagged).

Celery+Redis continue to run competitor scans. Temporal orchestrates
only the long-running Research Agent workflow (steps 1-10) including
the durable wait for founder review. When TEMPORAL_ENABLED is false
(default) these endpoints return 503 and the frontend falls back to
its local generator — existing behaviour is unchanged.
"""

import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.models.user import User

router = APIRouter(tags=["research-workflows"])

_SIGNAL_METHODS = {
    "approve": "approve",
    "reject": "reject",
    "edit": "edit",
    "request_more_research": "request_more_research",
    "mark_for_verification": "mark_for_verification",
}


class ResearchStartRequest(BaseModel):
    inputs: dict = Field(default_factory=dict)


class ResearchSignalRequest(BaseModel):
    signal: str
    notes: Optional[str] = None
    output: Optional[str] = None


def _require_enabled() -> None:
    if not get_settings().temporal_enabled:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Temporal research workflows are not enabled. "
                "Set TEMPORAL_ENABLED=true and run the temporal worker "
                "(see infra docker-compose `temporal` profile)."
            ),
        )


_client = None


async def _get_temporal_client():
    global _client
    if _client is None:
        from temporalio.client import Client

        settings = get_settings()
        _client = await Client.connect(
            settings.temporal_address, namespace=settings.temporal_namespace
        )
    return _client


def _check_owner(workflow_id: str, current_user: User) -> None:
    # Workflow IDs are issued as research-{user_id}-{uuid}; anything else
    # (or another user's prefix) is treated as not found.
    if not workflow_id.startswith(f"research-{current_user.id}-"):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Research workflow not found.",
        )


@router.get("/api/research/status")
def research_workflow_status(current_user: User = Depends(get_current_user)) -> dict:
    """Tell the UI whether durable workflows are on, so it can skip them quietly."""
    return {"temporal_enabled": bool(get_settings().temporal_enabled)}


@router.post(
    "/api/research/workflows",
    status_code=status.HTTP_202_ACCEPTED,
)
async def start_research_workflow(
    payload: ResearchStartRequest,
    current_user: User = Depends(get_current_user),
):
    """Start a durable Research Agent workflow (Temporal) and return its id."""
    _require_enabled()
    from app.workflows.research import ResearchAgentWorkflow

    settings = get_settings()
    client = await _get_temporal_client()
    workflow_id = f"research-{current_user.id}-{uuid.uuid4().hex}"
    await client.start_workflow(
        ResearchAgentWorkflow.run,
        {
            "inputs": payload.inputs or {},
            "review_timeout_days": settings.temporal_review_timeout_days,
        },
        id=workflow_id,
        task_queue=settings.temporal_task_queue,
        memo={"user_id": str(current_user.id)},
    )
    return {
        "workflow_id": workflow_id,
        "status": "running",
        "task_queue": settings.temporal_task_queue,
    }


@router.get("/api/research/workflows/{workflow_id}")
async def get_research_workflow(
    workflow_id: str,
    current_user: User = Depends(get_current_user),
):
    """Workflow status/progress/output (via Temporal query or result)."""
    _require_enabled()
    _check_owner(workflow_id, current_user)
    from app.workflows.research import ResearchAgentWorkflow

    client = await _get_temporal_client()
    handle = client.get_workflow_handle(workflow_id)
    try:
        description = await handle.describe()
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Research workflow not found.",
        ) from exc
    status_name = getattr(getattr(description, "status", None), "name", "UNKNOWN")
    if status_name == "COMPLETED":
        result = await handle.result()
        return {"workflow_id": workflow_id, "status": "completed", **result}
    try:
        state = await handle.query(ResearchAgentWorkflow.get_status)
    except Exception:
        state = {"status": status_name.lower()}
    return {"workflow_id": workflow_id, **state}


@router.post("/api/research/workflows/{workflow_id}/signal")
async def signal_research_workflow(
    workflow_id: str,
    payload: ResearchSignalRequest,
    current_user: User = Depends(get_current_user),
):
    """Send a founder-review decision into the workflow."""
    _require_enabled()
    _check_owner(workflow_id, current_user)
    method_name = _SIGNAL_METHODS.get(payload.signal)
    if not method_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Unknown signal '{payload.signal}'. Use one of {sorted(_SIGNAL_METHODS)}.",
        )
    if payload.signal == "reject" and not (payload.notes or "").strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A reason is required when rejecting a finding.",
        )
    client = await _get_temporal_client()
    handle = client.get_workflow_handle(workflow_id)
    from app.workflows.research import ResearchAgentWorkflow

    signal_fn = getattr(ResearchAgentWorkflow, method_name)
    await handle.signal(
        signal_fn,
        {"notes": payload.notes, "output": payload.output},
    )
    return {"workflow_id": workflow_id, "signal": payload.signal, "status": "signal_sent"}


@router.post("/api/research/workflows/{workflow_id}/cancel")
async def cancel_research_workflow(
    workflow_id: str,
    current_user: User = Depends(get_current_user),
):
    """Cancel a running research workflow (founder Stop action)."""
    _require_enabled()
    _check_owner(workflow_id, current_user)
    from app.workflows.research import ResearchAgentWorkflow

    client = await _get_temporal_client()
    handle = client.get_workflow_handle(workflow_id)
    await handle.cancel()
    return {"workflow_id": workflow_id, "status": "cancel_requested"}
