"""Quote verification by code, not by the model.

A quote counts as verified only if it appears in the text we actually
fetched for its source, after normalising whitespace, case, curly quotes
and dashes. Paraphrases never pass.
"""

import re
from typing import Optional

VERIFIED = "verified"
UNVERIFIED = "unverified"
SOURCE_ONLY = "source_only"

_TRANSLATE = str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", " ": " "})


def normalize(text: str) -> str:
    text = (text or "").translate(_TRANSLATE).lower()
    text = re.sub(r"[*_`#>|]", " ", text)  # markdown noise from readers
    return re.sub(r"\s+", " ", text).strip()


def check(quote: Optional[str], source_text: Optional[str], has_source: bool) -> str:
    q = normalize(quote or "").strip(" .\"'")
    if not has_source:
        return UNVERIFIED
    if len(q) < 8:
        return SOURCE_ONLY if not q else UNVERIFIED
    return VERIFIED if q in normalize(source_text or "") else UNVERIFIED
