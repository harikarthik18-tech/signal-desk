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

_FOOTER_MARKER_RE = re.compile(
    r"^(?:©\s*\d{4}.*|.*all rights reserved\.?|privacy policy|terms of (?:service|use)|"
    r"cookie(?:s| policy)?|help center|customer support|contact(?: us| information| sales| support| finance)?|"
    r"stay connected|connect with us.*|follow us|quick links|join our mailing list|"
    r"keep up with.*|request a demo.*|last updated:.*|"
    r"subscribe(?:\s+to\s+our\s+newsletter.*|\s+now)?|newsletter|learn more\s*→?|"
    r"instagram|youtube|linkedin|twitter|facebook|tiktok|x)$",
    re.I,
)
_FOOTER_MENU_RE = re.compile(
    r"^(?:features|resources|careers|pricing|blog|about(?: us)?|mentorship|events|"
    r"networking|clubs\s*&\s*communities|career opportunities|campus ambassadors|"
    r"←?\s*all blog posts|sign in|log in|get started|[\w.+-]+@[\w-]+\.[\w.-]+|"
    r"\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}|\d{2,5}\s+[A-Za-z0-9.\s]+,\s*[A-Za-z]{2}\s+\d{5}.*|"
    r"\d{2,5}\s+[A-Za-z0-9.\s#]+,\s*[A-Za-z]+\s+[A-Z]\d[A-Z]\s*\d[A-Z]\d.*)$",
    re.I,
)


def strip_footer_noise(text: str) -> str:
    """Drop trailing website footer / subscribe / contact menu boilerplate when 2+ markers cluster at the end."""
    if not text:
        return ""
    lines = text.splitlines()
    # Trim trailing blank lines first.
    while lines and not lines[-1].strip():
        lines.pop()
    if len(lines) < 4:
        return text

    cut = len(lines)
    markers = 0
    for idx in range(len(lines) - 1, max(-1, len(lines) - 40), -1):
        s = lines[idx].strip()
        if not s:
            cut = idx
            continue
        if len(s) > 100:
            break
        if _FOOTER_MARKER_RE.match(s):
            markers += 1
            cut = idx
            continue
        if _FOOTER_MENU_RE.match(s) or (
            markers >= 1 and len(s.split()) <= 5 and not s.endswith((".", "!", "?"))
        ):
            cut = idx
            continue
        break

    if markers >= 2 and cut > 0 and "\n".join(lines[:cut]).strip():
        return "\n".join(lines[:cut]).rstrip()
    return "\n".join(lines)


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

    return strip_footer_noise("\n".join(cleaned_lines))


def hash_text(content_text: str) -> str:
    """Compute a deterministic SHA-256 hex digest of extracted text."""
    return hashlib.sha256(content_text.encode("utf-8")).hexdigest()


def extract_and_hash(html: str) -> Tuple[str, str]:
    """Extract readable text from HTML and return (clean_text, sha256_hash)."""
    text = extract_readable_text(html)
    return text, hash_text(text)
