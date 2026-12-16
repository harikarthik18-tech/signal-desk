"""Temporal workflow for the AI Research Agent (steps 1-10).

Celery remains responsible for competitor scans. This workflow only
orchestrates the long-running research task, including the durable
wait for founder review (approve / reject / edit / request-more /
mark-for-verification signals). It is feature-flagged off by default
via ``TEMPORAL_ENABLED`` — see app/api/routes/research_workflows.py.
"""

from datetime import timedelta

from temporalio import workflow

with workflow.unsafe.imports_passed_through():
    from app.services.research_activities import (
        analyze_information,
        collect_sources,
        discover_opportunities,
        generate_findings,
        identify_competitors,
        identify_customer_problems,
        identify_information,
        identify_trends,
        understand_objective,
    )

_STEP_TIMEOUT = timedelta(seconds=180)


@workflow.defn(name="ResearchAgentWorkflow")
class ResearchAgentWorkflow:
    """Durable 10-step research workflow with human-review wait."""

    def __init__(self) -> None:
        self._status = "running"
        self._current_step = "starting"
        self._completed_steps: list[str] = []
        self._findings: list = []
        self._output: str = ""
        self._sources: list = []
        self._decision: dict | None = None
        self._verified = False
        self._more_research_requests = 0

    # ------------------------------------------------------------- signals
    @workflow.signal
    def approve(self, payload: dict | None = None) -> None:
        self._decision = {"decision": "approved", **(payload or {})}

    @workflow.signal
    def reject(self, payload: dict | None = None) -> None:
        self._decision = {"decision": "rejected", **(payload or {})}

    @workflow.signal
    def edit(self, payload: dict | None = None) -> None:
        self._decision = {"decision": "edited", **(payload or {})}
        edited = (payload or {}).get("output")
        if edited:
            self._output = str(edited)

    @workflow.signal
    def request_more_research(self, payload: dict | None = None) -> None:
        self._decision = {"decision": "more_research", **(payload or {})}

    @workflow.signal
    def mark_for_verification(self, payload: dict | None = None) -> None:
        self._verified = True

    # --------------------------------------------------------------- query
    @workflow.query
    def get_status(self) -> dict:
        return {
            "status": self._status,
            "current_step": self._current_step,
            "completed_steps": list(self._completed_steps),
            "findings": list(self._findings),
            "output": self._output,
            "sources": list(self._sources),
            "verified": self._verified,
            "decision": self._decision,
        }

    async def _step(self, name: str, activity, arg):
        self._current_step = name
        result = await workflow.execute_activity(
            activity, arg, start_to_close_timeout=_STEP_TIMEOUT
        )
        self._completed_steps.append(name)
        return result

    @workflow.run
    async def run(self, request: dict) -> dict:
        inputs = request.get("inputs") or {}
        timeout_days = int(request.get("review_timeout_days") or 7)

        understood = await self._step(
            "understand_objective", understand_objective, inputs
        )
        info = await self._step(
            "identify_information", identify_information, understood
        )
        collected = await self._step("collect_sources", collect_sources, inputs)
        self._sources = collected.get("sources") or []
        analysis = await self._step(
            "analyze_information",
            analyze_information,
            {"inputs": inputs, "collected": collected},
        )
        trends = await self._step(
            "identify_trends",
            identify_trends,
            {"understood": understood, "analysis": analysis},
        )
        competitors = await self._step(
            "identify_competitors",
            identify_competitors,
            {"understood": understood, "collected": collected},
        )
        problems = await self._step(
            "identify_customer_problems",
            identify_customer_problems,
            {"analysis": analysis},
        )
        opportunities = await self._step(
            "discover_opportunities",
            discover_opportunities,
            {"problems": problems},
        )
        generated = await self._step(
            "generate_findings",
            generate_findings,
            {
                "understood": understood,
                "collected": collected,
                "analysis": analysis,
                "trends": trends,
                "problems": problems,
                "opportunities": opportunities,
            },
        )
        self._findings = generated.get("findings") or []
        self._output = generated.get("output") or ""

        # Durable human-review wait (survives worker/server restarts).
        while True:
            self._status = "awaiting_review"
            self._current_step = "human_review"
            decided = await workflow.wait_condition(
                lambda: self._decision is not None,
                timeout=timedelta(days=timeout_days),
            )
            if not decided:
                self._decision = {"decision": "timeout"}
                break
            if self._decision.get("decision") == "more_research" and self._more_research_requests < 1:
                self._more_research_requests += 1
                self._decision = None
                self._status = "running"
                analysis = await self._step(
                    "analyze_information",
                    analyze_information,
                    {"inputs": inputs, "collected": collected},
                )
                problems = await self._step(
                    "identify_customer_problems",
                    identify_customer_problems,
                    {"analysis": analysis},
                )
                generated = await self._step(
                    "generate_findings",
                    generate_findings,
                    {
                        "understood": understood,
                        "collected": collected,
                        "analysis": analysis,
                        "trends": trends,
                        "problems": problems,
                        "opportunities": opportunities,
                    },
                )
                self._findings = generated.get("findings") or []
                self._output = generated.get("output") or ""
                continue
            break

        self._completed_steps.append("human_review")
        self._current_step = "completed"
        self._status = str((self._decision or {}).get("decision") or "completed")
        return {
            "status": self._status,
            "decision": self._decision,
            "verified": self._verified,
            "findings": self._findings,
            "output": self._output,
            "sources": self._sources,
            "completed_steps": list(self._completed_steps),
            "information_needed": info.get("information_needed") or [],
            "competitors": competitors.get("competitors") or [],
            "missing": [
                *(collected.get("missing") or []),
                *(competitors.get("missing") or []),
            ],
        }
