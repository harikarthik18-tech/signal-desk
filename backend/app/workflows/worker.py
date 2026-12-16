"""Temporal worker entrypoint: python -m app.workflows.worker

Runs beside Celery workers and only handles the Research Agent
workflow task queue. Enable with TEMPORAL_ENABLED=true and a
reachable Temporal server (see infra/docker-compose.prod.yml
`temporal` profile).
"""

import asyncio
import logging

from temporalio.client import Client
from temporalio.worker import Worker

from app.core.config import get_settings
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
from app.workflows.research import ResearchAgentWorkflow

logger = logging.getLogger(__name__)


async def main() -> None:
    settings = get_settings()
    client = await Client.connect(
        settings.temporal_address, namespace=settings.temporal_namespace
    )
    worker = Worker(
        client,
        task_queue=settings.temporal_task_queue,
        workflows=[ResearchAgentWorkflow],
        activities=[
            understand_objective,
            identify_information,
            collect_sources,
            analyze_information,
            identify_trends,
            identify_competitors,
            identify_customer_problems,
            discover_opportunities,
            generate_findings,
        ],
    )
    logger.info(
        "Temporal research worker listening on queue=%s namespace=%s",
        settings.temporal_task_queue,
        settings.temporal_namespace,
    )
    await worker.run()


if __name__ == "__main__":
    asyncio.run(main())
