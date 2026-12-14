from pydantic import BaseModel


class HealthResponse(BaseModel):
    """Stateless API health status response."""

    status: str
    service: str
    environment: str
    database: str
