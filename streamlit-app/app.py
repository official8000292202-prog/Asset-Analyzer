"""
app.py
------
Main Streamlit entry point for the Exam PDF Analyzer.

Layout:
  - Sidebar : upload, settings, database management
  - Main    : dashboard → scan results → duplicate groups
"""

import streamlit as st
import pandas as pd
from io import BytesIO

import database as db
import pdf_extractor as extractor
import question_parser as parser
import normalizer as norm
import matcher as match_engine
import export as exporter


# ---------------------------------------------------------------------------
# Page config (must be first Streamlit call)
# ---------------------------------------------------------------------------
st.set_page_config(
    page_title="Exam PDF Analyzer",
    page_icon="📄",
    layout="wide",
    initial_sidebar_state="expanded",
)

# ---------------------------------------------------------------------------
# Custom CSS — dark theme polish
# ---------------------------------------------------------------------------
st.markdown(
    """
    <style>
    /* Card-like containers */
    .block-container { padding-top: 1.5rem; }
    div[data-testid="stExpander"] { border-radius: 8px; margin-bottom: 0.5rem; }

    /* Metric tiles */
    div[data-testid="metric-container"] {
        background: #1A1F2E;
        border: 1px solid #2D3344;
        border-radius: 10px;
        padding: 0.8rem 1rem;
    }

    /* Progress label */
    .scan-label { font-size: 0.85rem; color: #94a3b8; margin-bottom: 0.2rem; }

    /* Badge pills */
    .badge-exact  { background:#1e40af; color:#bfdbfe; padding:2px 8px; border-radius:12px; font-size:0.78rem; }
    .badge-near   { background:#164e63; color:#a5f3fc; padding:2px 8px; border-radius:12px; font-size:0.78rem; }
    .badge-score  { background:#14532d; color:#bbf7d0; padding:2px 8px; border-radius:12px; font-size:0.78rem; }
    </style>
    """,
    unsafe_allow_html=True,
)


# ---------------------------------------------------------------------------
# Initialise DB
# ---------------------------------------------------------------------------
db.init_db()


# ---------------------------------------------------------------------------
# Session state defaults
# ---------------------------------------------------------------------------
if "scan_done" not in st.session_state:
    st.session_state.scan_done = False
if "groups" not in st.session_state:
    st.session_state.groups = []
if "questions" not in st.session_state:
    st.session_state.questions = []
if "stats" not in st.session_state:
    st.session_state.stats = {}
if "scan_messages" not in st.session_state:
    st.session_state.scan_messages = []

# If the DB already has data from a previous session, pre-load analysis
# so the user sees results immediately without needing to click Scan.
if not st.session_state.scan_done:
    _cached_questions = db.get_all_questions()
    if _cached_questions:
        _threshold_default = 85
        st.session_state.questions = _cached_questions
        st.session_state.groups = match_engine.find_duplicates(
            _cached_questions,
            threshold=_threshold_default,
            include_exact=True,
            include_near=True,
        )
        st.session_state.stats = match_engine.compute_stats(
            _cached_questions, st.session_state.groups
        )
        st.session_state.scan_done = True


# ---------------------------------------------------------------------------
# Sidebar
# ---------------------------------------------------------------------------
with st.sidebar:
    st.title("📄 Exam Analyzer")
    st.caption("Detect repeated questions across exam PDFs — no AI, pure logic.")
    st.divider()

    # ── Upload ──────────────────────────────────────────────────────────────
    st.subheader("1 · Upload PDFs")
    uploaded_files = st.file_uploader(
        "Drag-and-drop or click to browse",
        type=["pdf"],
        accept_multiple_files=True,
        label_visibility="collapsed",
    )

    # ── Settings ────────────────────────────────────────────────────────────
    st.divider()
    st.subheader("2 · Settings")

    threshold = st.slider(
        "Similarity threshold (%)",
        min_value=80,
        max_value=100,
        value=85,
        step=1,
        help="Minimum RapidFuzz score for two questions to be grouped as near-duplicates.",
    )

    include_exact = st.checkbox("Show exact duplicates", value=True)
    include_near  = st.checkbox("Show near-duplicates", value=True)

    st.divider()

    # ── Scan button ─────────────────────────────────────────────────────────
    scan_btn = st.button("🔍 Scan & Analyse", use_container_width=True, type="primary")

    st.divider()

    # ── Database management ─────────────────────────────────────────────────
    st.subheader("⚙️ Database")
    scanned_files = db.get_scanned_files()
    if scanned_files:
        st.caption(f"{len(scanned_files)} PDF(s) cached in database.")
        if st.button("🗑️ Clear all cached data", use_container_width=True):
            db.clear_database()
            st.session_state.scan_done = False
            st.session_state.groups   = []
            st.session_state.questions = []
            st.session_state.stats    = {}
            st.session_state.scan_messages = []
            st.success("Database cleared.")
            st.rerun()
    else:
        st.caption("No PDFs cached yet.")


# ---------------------------------------------------------------------------
# Scan logic
# ---------------------------------------------------------------------------
def run_scan(files, threshold, include_exact, include_near):
    """Process uploaded PDFs, store in DB, run duplicate analysis."""
    messages = []
    progress_bar = st.progress(0, text="Starting scan…")
    total = len(files)

    for file_idx, uploaded in enumerate(files):
        file_bytes = uploaded.read()
        filename   = uploaded.name
        file_hash  = db.compute_file_hash(file_bytes)

        progress_pct = int((file_idx / total) * 80)
        progress_bar.progress(progress_pct, text=f"Processing {filename} ({file_idx+1}/{total})")

        # Skip if already in DB (same name + hash)
        if db.is_already_scanned(filename, file_hash):
            messages.append(("info", f"⏭️ **{filename}** — already cached, skipped."))
            continue

        # Extract text
        result = extractor.extract_text_from_bytes(filename, file_bytes)

        if not result.success:
            messages.append(("error", f"❌ **{filename}** — {result.error}"))
            continue

        if result.is_image_only:
            messages.append(
                (
                    "warning",
                    f"⚠️ **{filename}** — appears to be a scanned/image-only PDF. "
                    "No text layer found. OCR is required to extract questions from this file.",
                )
            )
            continue

        # Parse questions
        questions = parser.parse_questions_from_document(result.pages)
        if not questions:
            messages.append(("warning", f"⚠️ **{filename}** — no questions found (empty or unusual format)."))
            continue

        # Normalize and store
        pdf_id = db.insert_pdf_record(filename, file_hash, result.total_pages)
        rows = [
            {
                "original_text":   q.original_text,
                "normalized_text": norm.normalize(q.original_text),
                "page_number":     q.page_number,
                "question_index":  q.question_index,
            }
            for q in questions
        ]
        db.insert_questions(pdf_id, rows)
        messages.append(("success", f"✅ **{filename}** — {len(questions)} questions extracted."))

    # ── Run duplicate analysis on the full DB ────────────────────────────────
    progress_bar.progress(85, text="Analysing duplicates…")
    all_questions = db.get_all_questions()

    groups = match_engine.find_duplicates(
        all_questions,
        threshold=threshold,
        include_exact=include_exact,
        include_near=include_near,
    )
    stats = match_engine.compute_stats(all_questions, groups)

    progress_bar.progress(100, text="Done!")

    return groups, all_questions, stats, messages


# ---------------------------------------------------------------------------
# Trigger scan
# ---------------------------------------------------------------------------
if scan_btn:
    if not uploaded_files and not db.get_scanned_files():
        st.warning("Please upload at least one PDF file before scanning.")
    else:
        with st.spinner(""):
            groups, questions, stats, messages = run_scan(
                uploaded_files or [],
                threshold=threshold,
                include_exact=include_exact,
                include_near=include_near,
            )
            st.session_state.groups   = groups
            st.session_state.questions = questions
            st.session_state.stats    = stats
            st.session_state.scan_messages = messages
            st.session_state.scan_done = True
        st.rerun()

# Also re-run analysis when settings change without re-scanning
elif st.session_state.scan_done:
    all_questions = db.get_all_questions()
    if all_questions:
        st.session_state.groups = match_engine.find_duplicates(
            all_questions,
            threshold=threshold,
            include_exact=include_exact,
            include_near=include_near,
        )
        st.session_state.stats = match_engine.compute_stats(
            all_questions, st.session_state.groups
        )
        st.session_state.questions = all_questions


# ---------------------------------------------------------------------------
# Main content
# ---------------------------------------------------------------------------
groups    = st.session_state.groups
questions = st.session_state.questions
stats     = st.session_state.stats

st.title("Exam PDF Analyzer")

# ── Welcome / empty state ────────────────────────────────────────────────────
if not st.session_state.scan_done and not db.get_scanned_files():
    st.info(
        "👈 Upload one or more exam PDF files using the sidebar, then click **Scan & Analyse** to detect repeated questions.",
        icon="ℹ️",
    )
    st.stop()


# ── Scan messages ────────────────────────────────────────────────────────────
if st.session_state.scan_messages:
    with st.expander("📋 Scan log", expanded=False):
        for level, msg in st.session_state.scan_messages:
            if level == "success":
                st.success(msg)
            elif level == "warning":
                st.warning(msg)
            elif level == "error":
                st.error(msg)
            else:
                st.info(msg)


# ── Dashboard metrics ────────────────────────────────────────────────────────
scanned_count = len(db.get_scanned_files())

st.subheader("Dashboard")
col1, col2, col3, col4, col5 = st.columns(5)
col1.metric("PDFs Scanned",       scanned_count)
col2.metric("Questions Extracted", stats.get("total_questions", 0))
col3.metric("Unique Questions",    stats.get("total_unique", 0))
col4.metric("Repeated Questions",  stats.get("total_repeated", 0))
col5.metric("Duplicate Groups",    stats.get("total_groups", 0))


# ── Top repeated questions ────────────────────────────────────────────────────
if groups:
    st.divider()
    st.subheader("🔝 Most Repeated Questions")
    top5 = groups[:5]
    for i, g in enumerate(top5, 1):
        st.markdown(
            f"**#{i}** &nbsp;"
            f"<span class='badge-exact'>{'Exact' if g.group_type == 'exact' else 'Near'}</span> &nbsp;"
            f"<span class='badge-score'>{g.count}× repeated</span> &nbsp;"
            f"Similarity: **{g.max_similarity:.0f}%**",
            unsafe_allow_html=True,
        )
        st.caption(g.representative[:200] + ("…" if len(g.representative) > 200 else ""))
        st.divider()


# ── Export ────────────────────────────────────────────────────────────────────
if groups:
    st.subheader("📥 Export Results")
    ex_col1, ex_col2 = st.columns(2)
    with ex_col1:
        csv_bytes = exporter.to_csv_bytes(groups)
        st.download_button(
            label="⬇️ Download CSV",
            data=csv_bytes,
            file_name="exam_duplicates.csv",
            mime="text/csv",
            use_container_width=True,
        )
    with ex_col2:
        xlsx_bytes = exporter.to_excel_bytes(groups)
        st.download_button(
            label="⬇️ Download Excel",
            data=xlsx_bytes,
            file_name="exam_duplicates.xlsx",
            mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            use_container_width=True,
        )


# ── Duplicate groups ──────────────────────────────────────────────────────────
st.divider()

if not groups:
    if st.session_state.scan_done or db.get_scanned_files():
        st.success("No duplicate questions found with the current settings.")
    st.stop()

# ── Search & filter bar ───────────────────────────────────────────────────────
st.subheader(f"🔍 Duplicate Groups ({len(groups)} found)")

filter_col1, filter_col2, filter_col3 = st.columns([3, 1, 1])
with filter_col1:
    search_query = st.text_input(
        "Search questions",
        placeholder="Type to filter by question text or PDF name…",
        label_visibility="collapsed",
    )
with filter_col2:
    filter_type = st.selectbox(
        "Type",
        options=["All", "Exact", "Near"],
        label_visibility="collapsed",
    )
with filter_col3:
    min_occurrences = st.number_input(
        "Min occurrences",
        min_value=2,
        max_value=50,
        value=2,
        label_visibility="collapsed",
    )

# Apply filters
filtered_groups = groups
if search_query:
    sq = search_query.lower()
    filtered_groups = [
        g for g in filtered_groups
        if sq in g.representative.lower()
        or any(sq in occ.filename.lower() or sq in occ.original_text.lower() for occ in g.occurrences)
    ]
if filter_type != "All":
    filtered_groups = [g for g in filtered_groups if g.group_type.capitalize() == filter_type]
filtered_groups = [g for g in filtered_groups if g.count >= min_occurrences]

st.caption(f"Showing **{len(filtered_groups)}** group(s) after filters.")

# ── Render each group ─────────────────────────────────────────────────────────
for group_idx, group in enumerate(filtered_groups, 1):
    badge_class = "badge-exact" if group.group_type == "exact" else "badge-near"
    badge_label = "Exact" if group.group_type == "exact" else "Near"

    header = (
        f"Group #{group_idx} — {group.count} occurrences &nbsp;"
        f"<span class='{badge_class}'>{badge_label}</span> &nbsp;"
        f"<span class='badge-score'>{group.max_similarity:.0f}% similarity</span>"
    )

    with st.expander(
        label=group.representative[:120] + ("…" if len(group.representative) > 120 else ""),
        expanded=False,
    ):
        st.markdown(header, unsafe_allow_html=True)
        st.divider()

        # Occurrence table
        occ_data = [
            {
                "Source PDF":  occ.filename,
                "Page":        occ.page_number,
                "Question":    occ.original_text[:300],
            }
            for occ in group.occurrences
        ]
        df = pd.DataFrame(occ_data)
        st.dataframe(df, use_container_width=True, hide_index=True)

        # Expandable originals
        with st.expander("📝 View full original texts", expanded=False):
            for occ in group.occurrences:
                st.markdown(f"**{occ.filename}** · Page {occ.page_number}")
                st.text(occ.original_text)
                st.divider()
