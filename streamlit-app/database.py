"""
database.py
-----------
SQLite database layer for caching extracted questions.
Avoids re-scanning PDFs that have already been processed.
"""

import sqlite3
import hashlib
from typing import Optional


DB_PATH = "exam_questions.db"


def _get_connection() -> sqlite3.Connection:
    """Return a connection with row_factory for dict-like access."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    """Create tables if they don't already exist."""
    with _get_connection() as conn:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS pdf_files (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                filename    TEXT    NOT NULL,
                file_hash   TEXT    NOT NULL,
                page_count  INTEGER,
                scanned_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(filename, file_hash)
            );

            CREATE TABLE IF NOT EXISTS questions (
                id                  INTEGER PRIMARY KEY AUTOINCREMENT,
                pdf_id              INTEGER NOT NULL REFERENCES pdf_files(id),
                original_text       TEXT    NOT NULL,
                normalized_text     TEXT    NOT NULL,
                page_number         INTEGER NOT NULL,
                question_index      INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_questions_normalized
                ON questions(normalized_text);

            CREATE INDEX IF NOT EXISTS idx_questions_pdf_id
                ON questions(pdf_id);
        """)


def compute_file_hash(file_bytes: bytes) -> str:
    """Return a SHA-256 hex digest of the file bytes."""
    return hashlib.sha256(file_bytes).hexdigest()


def is_already_scanned(filename: str, file_hash: str) -> bool:
    """Return True if this exact file (by name + hash) is already in the DB."""
    with _get_connection() as conn:
        row = conn.execute(
            "SELECT id FROM pdf_files WHERE filename = ? AND file_hash = ?",
            (filename, file_hash),
        ).fetchone()
    return row is not None


def get_existing_pdf_by_name(filename: str) -> Optional[dict]:
    """
    Return the existing DB record for *filename* (any hash), or None.
    Used to detect re-uploads of the same filename with different content.
    """
    with _get_connection() as conn:
        row = conn.execute(
            "SELECT id, filename, file_hash FROM pdf_files WHERE filename = ?",
            (filename,),
        ).fetchone()
    return dict(row) if row else None


def insert_pdf_record(filename: str, file_hash: str, page_count: int) -> int:
    """
    Insert a PDF file record and return its new id.
    If the same filename already exists with a different hash (re-upload),
    the old record and its questions are removed first so the new scan
    replaces the stale data cleanly.
    """
    with _get_connection() as conn:
        existing = conn.execute(
            "SELECT id FROM pdf_files WHERE filename = ?", (filename,)
        ).fetchone()

        if existing is not None:
            old_id = existing["id"]
            conn.execute("DELETE FROM questions WHERE pdf_id = ?", (old_id,))
            conn.execute("DELETE FROM pdf_files WHERE id = ?", (old_id,))

        cur = conn.execute(
            "INSERT INTO pdf_files (filename, file_hash, page_count) VALUES (?, ?, ?)",
            (filename, file_hash, page_count),
        )
        conn.commit()
        return cur.lastrowid


def insert_questions(pdf_id: int, questions: list[dict]) -> None:
    """
    Bulk-insert extracted questions.

    Each dict must have:
        original_text, normalized_text, page_number, question_index
    """
    with _get_connection() as conn:
        conn.executemany(
            """
            INSERT INTO questions
                (pdf_id, original_text, normalized_text, page_number, question_index)
            VALUES (:pdf_id, :original_text, :normalized_text, :page_number, :question_index)
            """,
            [{**q, "pdf_id": pdf_id} for q in questions],
        )
        conn.commit()


def get_all_questions() -> list[dict]:
    """Return every question joined with its PDF filename."""
    with _get_connection() as conn:
        rows = conn.execute(
            """
            SELECT
                q.id,
                q.original_text,
                q.normalized_text,
                q.page_number,
                q.question_index,
                p.filename
            FROM questions q
            JOIN pdf_files p ON p.id = q.pdf_id
            ORDER BY p.filename, q.page_number, q.question_index
            """
        ).fetchall()
    return [dict(r) for r in rows]


def get_scanned_files() -> list[dict]:
    """Return metadata for every PDF that has been scanned."""
    with _get_connection() as conn:
        rows = conn.execute(
            "SELECT filename, file_hash, page_count, scanned_at FROM pdf_files ORDER BY scanned_at"
        ).fetchall()
    return [dict(r) for r in rows]


def delete_pdf_record(filename: str) -> None:
    """Remove a PDF and all its questions from the database."""
    with _get_connection() as conn:
        conn.execute(
            "DELETE FROM questions WHERE pdf_id = (SELECT id FROM pdf_files WHERE filename = ?)",
            (filename,),
        )
        conn.execute("DELETE FROM pdf_files WHERE filename = ?", (filename,))
        conn.commit()


def clear_database() -> None:
    """Wipe all data (for reset / fresh start)."""
    with _get_connection() as conn:
        conn.executescript(
            "DELETE FROM questions; DELETE FROM pdf_files; VACUUM;"
        )
