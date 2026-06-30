"""
question_parser.py
------------------
Splits a page's raw text into individual questions.

Strategy:
1. Attempt pattern-based splitting on common exam question markers
   (numbered lines, lettered sub-questions, etc.).
2. Fall back to paragraph splitting when no markers are found.

Each returned Question carries its original text, page number, and
a sequential index within the document.
"""

import re
from dataclasses import dataclass
from typing import Iterator


@dataclass
class Question:
    original_text: str
    page_number: int
    question_index: int   # global index within the document (0-based)


# ---------------------------------------------------------------------------
# Regex patterns for identifying the *start* of a new question
# ---------------------------------------------------------------------------

# Numbered question starters at line-start:
#   "1."  "1)"  "Q1."  "Q.1"  "Question 1"
_NUMBERED_START = re.compile(
    r"(?m)^(?:"
    r"(?:Q(?:uestion)?\.?\s*)?\d{1,3}[.)]"   # 1. 1) Q1. Q1) Question 1.
    r"|\(\d{1,3}\)"                            # (1)
    r")\s",
    re.IGNORECASE,
)

# Lettered sub-question starters:  "(a)"  "a)"  "a."
_LETTERED_START = re.compile(
    r"(?m)^(?:\([a-z]\)|[a-z][.)]\s)",
    re.IGNORECASE,
)

# Minimum character count to count as a real question (filter noise)
_MIN_QUESTION_CHARS = 15


def parse_questions_from_page(page_text: str, page_number: int, start_index: int = 0) -> list[Question]:
    """
    Split *page_text* into Question objects.

    Args:
        page_text:    Raw text of one PDF page.
        page_number:  1-based page number.
        start_index:  The running question counter before this page.

    Returns:
        List of Question objects with question_index starting at start_index.
    """
    if not page_text or not page_text.strip():
        return []

    # Choose splitting strategy
    if _NUMBERED_START.search(page_text):
        segments = _split_by_pattern(page_text, _NUMBERED_START)
    elif _LETTERED_START.search(page_text):
        segments = _split_by_pattern(page_text, _LETTERED_START)
    else:
        segments = _split_by_paragraphs(page_text)

    questions: list[Question] = []
    idx = start_index

    for seg in segments:
        seg = seg.strip()
        if len(seg) >= _MIN_QUESTION_CHARS:
            questions.append(
                Question(
                    original_text=seg,
                    page_number=page_number,
                    question_index=idx,
                )
            )
            idx += 1

    return questions


def parse_questions_from_document(pages: list) -> list[Question]:
    """
    Parse all questions across a list of PageText objects.

    Args:
        pages: List of PageText (from pdf_extractor.ExtractionResult.pages)

    Returns:
        Flat list of all Question objects in document order.
    """
    all_questions: list[Question] = []
    running_index = 0

    for page in pages:
        qs = parse_questions_from_page(
            page_text=page.text,
            page_number=page.page_number,
            start_index=running_index,
        )
        all_questions.extend(qs)
        running_index += len(qs)

    return all_questions


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------

def _split_by_pattern(text: str, pattern: re.Pattern) -> list[str]:
    """
    Split *text* at every position where *pattern* matches the start of a line.
    The match itself is included at the beginning of each segment.
    """
    matches = list(pattern.finditer(text))
    if not matches:
        return [text]

    segments = []
    for i, m in enumerate(matches):
        start = m.start()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        segments.append(text[start:end].strip())

    # Include any text that appears before the first match (could be a header)
    preamble = text[: matches[0].start()].strip()
    if len(preamble) >= _MIN_QUESTION_CHARS:
        segments.insert(0, preamble)

    return segments


def _split_by_paragraphs(text: str) -> list[str]:
    """
    Fallback: split on blank lines (paragraph boundaries).
    """
    return [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
