import hashlib
import html as html_lib
import re
from typing import List, Optional, Tuple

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


_JUNK_LINE_RE = re.compile(
    r"^(?:skip to (?:main )?content|no[- ]access|unlock premium(?:\s+.*)?|"
    r"related (?:industry )?(?:reports?|posts?|articles?)(?:\s+.*)?|recent posts?|see all|"
    r"read more|show more|load more|accept(?: all)?|we use cookies.*|cookie(?:s)? settings|"
    r"request (?:a )?(?:free )?sample|download(?: pdf)?|buy now|table of contents?|listen|"
    r"talk to our experts|share(?: this)?(?: article)?|advertisement|sponsored|"
    r"subscribe(?: to .*)?|sign in|log in|login|menu|search|close|previous|next|"
    r"back to top|←?\s*all (?:blog )?posts|more articles|view all.*|join (?:our|the).*|"
    r"stay connected|follow us.*)$",
    re.I,
)
_SECTION_END_RE = re.compile(
    r"^(?:related (?:industry )?(?:reports?|posts?|articles?)|recent posts?|more articles|"
    r"recommended(?: for you)?|you may also like|quick links)$",
    re.I,
)
_SUPPORT_LINK_RE = re.compile(
    r"^(?:contact(?:\s+us)?|customer\s+support|support|help(?:\s+center)?|"
    r"get\s+(?:help|support)|faq|privacy\s+policy|terms(?:\s+(?:of\s+)?(?:service|use))?)$",
    re.I,
)
_MD_LINK_RE = re.compile(r"\[([^\]]+)\]\(((?:https?://|mailto:)[^\s)]+)\)")
_TABLE_ROW_RE = re.compile(r"^\s*\|.*\|\s*$")
_TABLE_SEP_RE = re.compile(r"^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$")
_TAG_HTML_RE = re.compile(r"<[a-z!/][^>]*>", re.I)
_CDATA_RE = re.compile(r"<!\[CDATA\[([\s\S]*?)\]\]>")
_SCRIPT_STYLE_RE = re.compile(r"<(script|style|noscript)\b[^>]*>[\s\S]*?</\1>", re.I)
_BR_RE = re.compile(r"<br\s*/?>", re.I)
_LI_OPEN_RE = re.compile(r"<li\b[^>]*>", re.I)
_BLOCK_CLOSE_RE = re.compile(
    r"</(?:p|div|li|h[1-6]|tr|item|title|description|section|article|ul|ol)>", re.I
)


def _strip_markup(text: str) -> str:
    """Turn HTML/XML/RSS fragments that sometimes slip through readers into readable text."""
    if not text:
        return ""
    s = _CDATA_RE.sub(r"\1", text)
    if not _TAG_HTML_RE.search(s):
        return s
    s = _SCRIPT_STYLE_RE.sub(" ", s)
    s = _BR_RE.sub("\n", s)
    s = _LI_OPEN_RE.sub("\n• ", s)
    s = _BLOCK_CLOSE_RE.sub("\n", s)
    s = re.sub(r"<[^>]+>", " ", s)
    s = _CDATA_RE.sub(r"\1", s)
    s = html_lib.unescape(s)
    return s.replace("\u00a0", " ")


def _clean_inline(line: str) -> str:
    if not line:
        return ""
    out = line.replace("\u00a0", " ")
    out = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", out)
    links: List[str] = []

    def _stash(match: re.Match) -> str:
        links.append(match.group(0))
        return f"\x00{len(links) - 1}\x00"

    out = _MD_LINK_RE.sub(_stash, out)
    out = re.sub(r"<(?:br|hr)\s*/?>", " ", out, flags=re.I)
    out = re.sub(r"<[^>]+>", " ", out)
    out = re.sub(r"\*\*([^*]+)\*\*", r"\1", out)
    out = re.sub(r"__([^_]+)__", r"\1", out)
    out = re.sub(r"~~([^~]+)~~", r"\1", out)
    out = re.sub(r"`([^`]+)`", r"\1", out)
    out = re.sub(r"(^|[^*])\*([^*\n]+)\*(?!\*)", r"\1\2", out)
    out = re.sub(r"(^|[^_])_([^_\n]+)_(?!_)", r"\1\2", out)
    out = re.sub(r"\\([\\`*_{}\[\]()#+\-.!|])", r"\1", out)
    out = re.sub(r"\x00(\d+)\x00", lambda m: links[int(m.group(1))], out)
    return re.sub(r"\s+", " ", out).strip()


def _tidy_line(line: str) -> str:
    out = _clean_inline(line)
    out = re.sub(r"^#{1,6}\s+", "", out)
    out = re.sub(r"\s+#+\s*$", "", out)
    out = re.sub(r"^\s*[-*+]\s+", "• ", out)
    out = re.sub(r"^\s*>\s?", "", out)
    out = re.sub(r"\s+/\s+", ", ", out)
    out = re.sub(r",(?=\S)", ", ", out)
    out = re.sub(r"\[\s*(?:\.\.\.|…)\s*\]", "", out)
    out = re.sub(r"\s+([,.;:!?])", r"\1", out)
    out = re.sub(r"^[\s|•·\-–—]+$", "", out)
    return re.sub(r"\s+", " ", out).strip()


def _is_support_line(text: str) -> bool:
    s = (text or "").strip()
    if _SUPPORT_LINK_RE.match(s):
        return True
    md = re.match(r"^\[([^\]]+)\]\((?:https?://|mailto:)[^\s)]+\)$", s)
    return bool(md and _SUPPORT_LINK_RE.match(md.group(1).strip()))


def _split_table_row(line: str) -> List[str]:
    s = line.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|"):
        s = s[:-1]
    return [re.sub(r"^\[\s*(?:\.\.\.|…)?\s*\]$", "", _tidy_line(c)).strip() for c in s.split("|")]


def _convert_table_block(block: List[str]) -> List[str]:
    raw_rows: List[List[str]] = []
    header: Optional[List[str]] = None
    for line in block:
        if _TABLE_SEP_RE.match(line):
            if raw_rows:
                header = raw_rows.pop()
            continue
        raw_rows.append(_split_table_row(line))
    out: List[str] = []
    if (
        header
        and any(header)
        and not all(re.match(r"^(?:name|item|metric|field|value)$", c, re.I) for c in header)
    ):
        label = " — ".join(c for c in header if c)
        if label:
            out.append(label)
    for cells in raw_rows:
        if not any(cells):
            continue
        if len(cells) >= 2 and cells[0] and cells[1]:
            rest = [c for c in cells[1:] if c]
            out.append(f"{cells[0]}: {' — '.join(rest)}")
        elif cells[0]:
            out.append(cells[0])
        else:
            rest = [c for c in cells if c]
            if rest:
                out.append(" — ".join(rest))
    return out


def clean_source_text(text: str) -> str:
    """Clean scraped source text: readable markdown tables, no raw markup, nav/footer/junk removed."""
    if not text:
        return ""
    raw = _strip_markup(text)
    lines = [l.replace("\u00a0", " ") for l in raw.splitlines()]

    # Drop leading navigation menus when a page starts with many short nav lines before the article.
    first_content = next(
        (i for i, l in enumerate(lines) if len(l.strip()) >= 120 and re.search(r"[.!?](\s|$)", l.strip())),
        -1,
    )
    if first_content >= 6 and all(len(l.strip()) <= 120 for l in lines[:first_content]):
        lines = lines[first_content:]

    blocks: List[str] = []
    i = 0
    while i < len(lines):
        raw_line = lines[i]
        trimmed = raw_line.strip()
        if _TABLE_ROW_RE.match(trimmed) or _TABLE_SEP_RE.match(trimmed):
            block: List[str] = []
            while i < len(lines) and (
                _TABLE_ROW_RE.match(lines[i].strip()) or _TABLE_SEP_RE.match(lines[i].strip())
            ):
                block.append(lines[i])
                i += 1
            rows = _convert_table_block(block)
            if rows and blocks and blocks[-1] != "":
                blocks.append("")
            for row in rows:
                if row:
                    blocks.append(row)
                    blocks.append("")
            i += 1
            continue
        is_heading = bool(re.match(r"^#{1,6}\s+", trimmed))
        cleaned = _tidy_line(raw_line)
        if not cleaned:
            if blocks and blocks[-1] != "":
                blocks.append("")
            i += 1
            continue
        if _SECTION_END_RE.match(cleaned) and sum(1 for b in blocks if b) >= 4:
            for rest_line in lines[i + 1 :]:
                support = _tidy_line(rest_line)
                if support and _is_support_line(support):
                    blocks.extend(["", support])
            break
        if _JUNK_LINE_RE.match(cleaned):
            i += 1
            continue
        if re.match(r"^[|•·\-–—\s]+$", cleaned):
            i += 1
            continue
        if is_heading and blocks and blocks[-1] != "":
            blocks.append("")
        blocks.append(cleaned)
        if is_heading:
            blocks.append("")
        i += 1

    deduped: List[str] = []
    for line in blocks:
        if line and deduped and deduped[-1] == line:
            continue
        deduped.append(line)

    end = len(deduped)
    while end > 0 and not deduped[end - 1].strip():
        end -= 1
    cut = end
    markers = 0
    support_lines: List[Tuple[int, str]] = []
    for idx in range(end - 1, -1, -1):
        if end - 1 - idx >= 100:
            break
        s = deduped[idx].strip()
        if not s:
            cut = idx
            continue
        if _is_support_line(s):
            support_lines.insert(0, (idx, s))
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

    if markers >= 2 and cut > 0:
        result_lines = deduped[:cut]
        kept = [s for idx, s in support_lines if cut <= idx < end]
        if kept:
            while result_lines and not result_lines[-1].strip():
                result_lines.pop()
            for line in kept:
                result_lines.extend(["", line])
    else:
        result_lines = deduped

    result = re.sub(r"\n{3,}", "\n\n", "\n".join(result_lines)).strip()
    return result or raw.strip()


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
