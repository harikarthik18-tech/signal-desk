from typing import Optional

from pydantic import BaseModel


class HealthResponse(BaseModel):
    """Stateless API health status response."""

    status: str
    service: str
    environment: str
    database: str
    read_replica: Optional[str] = None
    redis: Optional[str] = None
    instance_id: Optional[str] = None
