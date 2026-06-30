"""
normalizer.py
-------------
Text normalization pipeline for exam questions.

Normalization steps (in order):
1. Lowercase
2. Strip leading question labels  (Q1, 1., (a), a), etc.)
3. Replace all numeric literals with <NUM>
4. Collapse whitespace
5. Remove punctuation that isn't a math/science symbol
"""

import re


# ---------------------------------------------------------------------------
# Patterns
# ---------------------------------------------------------------------------

# Matches common leading question labels at the start of a string:
#   "Q1.", "Q.1", "1.", "1)", "(1)", "(a)", "a.", "a)", "Part A:"
_LEADING_LABEL_RE = re.compile(
    r"^(?:"
    r"q\.?\s*\d+"           # Q1, Q.1
    r"|part\s+[a-z]"        # Part a, Part B
    r"|(?:\(\s*)?[a-z]\s*[)\.]"  # (a) a) a.
    r"|(?:\(\s*)?\d+\s*[).]"     # (1) 1) 1.
    r")\s*",
    re.IGNORECASE,
)

# Matches any standalone number (integer or decimal), including negative.
_NUMBER_RE = re.compile(r"-?\b\d+(?:[.,]\d+)*\b")

# Punctuation to remove (keep: + - * / = < > ^ % . , _ ? ! ( ) [ ] { } | # @)
_JUNK_PUNCT_RE = re.compile(r"[\"'`~&;:\\]")

# Collapse runs of whitespace into a single space
_WHITESPACE_RE = re.compile(r"\s+")


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def normalize(text: str) -> str:
    """
    Return a fully normalized version of *text* suitable for duplicate
    detection.  Preserves mathematical symbols; replaces numerics with <NUM>.
    """
    if not text or not text.strip():
        return ""

    s = text.strip()

    # 1. Lowercase
    s = s.lower()

    # 2. Strip leading question labels (repeat to handle "Q1. (a) ...")
    for _ in range(3):
        s = _LEADING_LABEL_RE.sub("", s).strip()

    # 3. Replace numbers with placeholder
    s = _NUMBER_RE.sub("<NUM>", s)

    # 4. Remove junk punctuation
    s = _JUNK_PUNCT_RE.sub(" ", s)

    # 5. Collapse whitespace
    s = _WHITESPACE_RE.sub(" ", s).strip()

    return s


def normalize_for_exact(text: str) -> str:
    """
    Stricter normalization for *exact* duplicate detection.
    Additionally strips all remaining punctuation and <NUM> tokens.
    """
    s = normalize(text)
    # Remove <NUM> placeholders entirely so "find 3 apples" == "find 7 apples"
    s = s.replace("<num>", "").strip()
    s = re.sub(r"[^\w\s]", " ", s)
    s = _WHITESPACE_RE.sub(" ", s).strip()
    return s
