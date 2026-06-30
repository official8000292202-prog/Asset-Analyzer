"""
pdf_extractor.py
----------------
Extracts raw text from PDF files using PyMuPDF (fitz).

Returns per-page text so downstream parsers know which page each question
came from.  Handles corrupted files and scanned/image-only PDFs gracefully.
"""

import fitz  # PyMuPDF
from dataclasses import dataclass, field


@dataclass
class PageText:
    page_number: int   # 1-based
    text: str


@dataclass
class ExtractionResult:
    filename: str
    pages: list[PageText] = field(default_factory=list)
    is_image_only: bool = False
    error: str | None = None

    @property
    def success(self) -> bool:
        return self.error is None

    @property
    def total_pages(self) -> int:
        return len(self.pages)

    @property
    def all_text(self) -> str:
        return "\n".join(p.text for p in self.pages)


# Threshold: if average chars per page is below this, we consider the PDF
# to be image-only (scanned without an OCR text layer).
_IMAGE_ONLY_CHAR_THRESHOLD = 30


def extract_text_from_bytes(filename: str, file_bytes: bytes) -> ExtractionResult:
    """
    Extract text from *file_bytes* (a PDF loaded into memory).

    Args:
        filename:   Original file name (used for reporting only).
        file_bytes: Raw PDF bytes.

    Returns:
        ExtractionResult with per-page text or an error description.
    """
    result = ExtractionResult(filename=filename)

    try:
        doc = fitz.open(stream=file_bytes, filetype="pdf")
    except Exception as exc:
        result.error = f"Cannot open PDF: {exc}"
        return result

    if doc.page_count == 0:
        result.error = "PDF has no pages."
        doc.close()
        return result

    pages: list[PageText] = []
    total_chars = 0

    for page_idx in range(doc.page_count):
        try:
            page = doc.load_page(page_idx)
            text = page.get_text("text")  # plain text extraction
            text = text.strip()
            total_chars += len(text)
            pages.append(PageText(page_number=page_idx + 1, text=text))
        except Exception as exc:
            # Log the bad page but keep going
            pages.append(PageText(page_number=page_idx + 1, text=""))

    doc.close()

    result.pages = pages

    # Heuristic: if the average chars per page is very low, it's likely a
    # scanned PDF with no text layer.
    if pages:
        avg_chars = total_chars / len(pages)
        if avg_chars < _IMAGE_ONLY_CHAR_THRESHOLD:
            result.is_image_only = True

    return result
