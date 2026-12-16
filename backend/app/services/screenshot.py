import io
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from app.core.config import Settings, get_settings


def get_screenshots_dir(settings: Optional[Settings] = None) -> Path:
    cfg = settings or get_settings()
    configured = getattr(cfg, "screenshots_dir", "") or ""
    if configured:
        return Path(configured)
    # Sibling of reports_dir (default ./storage/reports -> ./storage/screenshots)
    return Path(cfg.reports_dir).parent / "screenshots"


def compute_average_hash(data: bytes) -> Optional[str]:
    """8x8 average hash hex (16 hex chars) of PNG/JPEG bytes via Pillow."""
    try:
        from PIL import Image
    except Exception:
        return None
    try:
        img = Image.open(io.BytesIO(data))
        gray = img.convert("L").resize((8, 8))
        pixels = list(gray.tobytes())
        mean = sum(pixels) / len(pixels) if pixels else 0
        bits = 0
        for i, p in enumerate(pixels):
            if p >= mean:
                bits |= 1 << (63 - i)
        return f"{bits:016x}"
    except Exception:
        return None


def average_hash_from_image_bytes(data: bytes) -> Optional[str]:
    return compute_average_hash(data)


def hamming_distance(hash_a: Optional[str], hash_b: Optional[str]) -> Optional[int]:
    if not hash_a or not hash_b:
        return None
    try:
        a = int(hash_a, 16)
        b = int(hash_b, 16)
    except (ValueError, TypeError):
        return None
    return bin(a ^ b).count("1")


def save_screenshot(data: bytes, tracked_page_id: int, settings: Optional[Settings] = None) -> str:
    """Persist screenshot PNG to Cloudinary (when configured) or local disk."""
    cfg = settings or get_settings()
    ts = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    name = f"{ts}_{uuid.uuid4().hex}.png"

    from app.services.object_storage import ObjectStorageService

    storage = ObjectStorageService(cfg)
    if storage.is_cloudinary_configured:
        uploaded = storage.put_bytes(
            f"screenshots/page_{tracked_page_id}/{name}",
            data,
            content_type="image/png",
        )
        if uploaded:
            return uploaded

    base = get_screenshots_dir(cfg)
    dest_dir = base / str(tracked_page_id)
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / name
    dest.write_bytes(data)
    return str(dest)


def resolve_screenshot_path(screenshot_path: str, settings: Optional[Settings] = None) -> Path:
    p = Path(screenshot_path)
    if p.is_absolute():
        return p
    screenshots_dir = get_screenshots_dir(settings)
    # Stored path may be relative to cwd (e.g. storage/screenshots/...) or
    # relative to the screenshots dir itself.
    candidates = [Path.cwd() / p, screenshots_dir / p, screenshots_dir / p.name]
    for c in candidates:
        if c.exists():
            return c
    return candidates[0]


def screenshot_url_for_snapshot(snapshot) -> Optional[str]:
    if snapshot is None:
        return None
    path = getattr(snapshot, "screenshot_path", None)
    if not path:
        return None
    snap_id = getattr(snapshot, "id", None)
    if snap_id is None:
        return None
    return f"/api/snapshots/{snap_id}/screenshot"
