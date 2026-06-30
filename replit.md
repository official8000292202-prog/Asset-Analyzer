# Exam PDF Analyzer

A Python/Streamlit web app that scans exam PDF files, extracts questions, and identifies exact and near-duplicate questions across all uploaded exams — no AI, pure text normalization + RapidFuzz fuzzy matching.

## Run & Operate

- `cd streamlit-app && streamlit run app.py --server.port 5000` — run the Streamlit app
- Workflow: **Exam PDF Analyzer** — configured and auto-starts

## Stack

- Python 3.11
- Streamlit 1.45.1
- PyMuPDF (fitz) — PDF text extraction
- RapidFuzz — fuzzy duplicate matching (token sort ratio)
- SQLite — question cache (avoids re-scanning PDFs)
- Pandas + openpyxl — export to CSV / Excel

## Where things live

```
streamlit-app/
  app.py               Main Streamlit UI (sidebar, dashboard, results, export)
  pdf_extractor.py     Extract per-page text from PDF bytes via PyMuPDF
  question_parser.py   Split page text into Question objects (regex + paragraph fallback)
  normalizer.py        Lowercase, strip labels, replace numbers with <NUM>, collapse whitespace
  matcher.py           Exact + near-dup detection (Union-Find clustering); compute_stats()
  database.py          SQLite CRUD — pdf_files + questions tables, file-hash caching
  export.py            CSV and Excel export of DuplicateGroup results
  requirements.txt
  .streamlit/config.toml
  exam_questions.db    SQLite DB (created on first run, gitignored)
```

## Architecture decisions

- **Union-Find for near-dup clustering** — handles transitive chains (A~B, B~C → same group) correctly, unlike a greedy pair-assignment approach.
- **DB-primary-key for stats** — `compute_stats()` uses the DB `id` column (globally unique) to count repeated questions, avoiding `question_index` collisions across different PDFs.
- **File-hash caching** — PDFs are identified by `(filename, file_hash)`. Re-uploading the same filename with different content automatically replaces the stale record.
- **No AI/LLM** — all matching is regex normalization + RapidFuzz `token_sort_ratio`. Designed to be extendable with AI later.
- **Similarity threshold is user-adjustable** (80–100%) via sidebar slider, applied at query time without re-scanning.

## Product

- Upload 1–500 exam PDFs
- Dashboard: PDFs scanned, questions extracted, unique vs. repeated counts
- Expandable duplicate groups: source PDF, page, original text, similarity score
- Search + filter by text, group type (exact/near), minimum occurrences
- Export results to CSV or Excel (two sheets: full detail + summary)

## User preferences

_Populate as you build._

## Gotchas

- Scanned/image-only PDFs (no text layer) are detected and flagged — OCR is required for those.
- Corrupted PDFs are caught and reported without crashing the scan.
- The DB file `exam_questions.db` is created in the working directory (streamlit-app/).
