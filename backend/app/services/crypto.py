"""Fernet encryption for connector secrets (tokens, webhook URLs).

The key comes from CONNECTOR_ENCRYPTION_KEY (a Fernet key). Without it, a key
is derived from JWT_SECRET_KEY so development works; production should set
its own key so rotating the JWT secret never breaks stored connectors.
"""

import base64
import hashlib
import json
from typing import Any, Dict

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import Settings, get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)


class CredentialError(RuntimeError):
    pass


def _fernet(settings: Settings) -> Fernet:
    key = (settings.connector_encryption_key or "").strip()
    if key:
        return Fernet(key.encode())
    derived = hashlib.sha256(("signaldesk-connectors:" + settings.jwt_secret_key).encode()).digest()
    return Fernet(base64.urlsafe_b64encode(derived))


def encrypt_json(data: Dict[str, Any], settings: Settings | None = None) -> str:
    return _fernet(settings or get_settings()).encrypt(json.dumps(data).encode()).decode()


def decrypt_json(token: str, settings: Settings | None = None) -> Dict[str, Any]:
    try:
        return json.loads(_fernet(settings or get_settings()).decrypt(token.encode()).decode())
    except (InvalidToken, ValueError) as exc:
        logger.warning("Connector credentials could not be decrypted (key changed?)")
        raise CredentialError("Stored credentials could not be read. Please reconnect.") from exc
