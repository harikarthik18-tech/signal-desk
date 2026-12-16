import hashlib
import re
from typing import Tuple

from bs4 import BeautifulSoup, FeatureNotFound

_NOISE_TAGS = (
    "script",
    "style",
    "noscript",
    "template",
    "svg",
    "canvas",
    "iframe",
    "nav",
    "footer",
    "header",
    "aside",
    "form",
    "button",
    "input",
    "select",
    "textarea",
)

_NOISE_ROLES = frozenset({"navigation", "banner", "contentinfo"})


def _make_soup(html: str) -> BeautifulSoup:
    try:
        return BeautifulSoup(html, "lxml")
    except FeatureNotFound:
        return BeautifulSoup(html, "html.parser")


def extract_readable_text(html: str) -> str:
    """Extract clean readable text from HTML, stripping nav, scripts, and footers.

    Scraped text is untrusted data and returned strictly as plain text.
    """
    if not html or not html.strip():
        return ""

    soup = _make_soup(html)

    for tag in soup.find_all(_NOISE_TAGS):
        tag.decompose()

    for element in soup.find_all(attrs={"role": True}):
        role_val = element.get("role")
        if isinstance(role_val, str) and role_val.strip().lower() in _NOISE_ROLES:
            element.decompose()

    for element in soup.find_all(attrs={"aria-hidden": "true"}):
        element.decompose()

    root = soup.body if soup.body is not None else soup
    raw_text = root.get_text(separator="\n")

    cleaned_lines = []
    for line in raw_text.splitlines():
        normalized = re.sub(r"[ \t\r\f\v]+", " ", line).strip()
        if normalized:
            cleaned_lines.append(normalized)

    return "\n".join(cleaned_lines)


def hash_text(content_text: str) -> str:
    """Compute a deterministic SHA-256 hex digest of extracted text."""
    return hashlib.sha256(content_text.encode("utf-8")).hexdigest()


def extract_and_hash(html: str) -> Tuple[str, str]:
    """Extract readable text from HTML and return (clean_text, sha256_hash)."""
    text = extract_readable_text(html)
    return text, hash_text(text)
