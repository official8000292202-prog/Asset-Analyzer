"""
export.py
---------
Export duplicate-analysis results to CSV and Excel (xlsx) formats.

Both formats include:
- Group index
- Group type (exact / near)
- Similarity score
- Number of occurrences
- Source PDF filename
- Page number
- Original question text
"""

import io
import pandas as pd
from matcher import DuplicateGroup


def _groups_to_dataframe(groups: list[DuplicateGroup]) -> pd.DataFrame:
    """
    Flatten the list of DuplicateGroup objects into a tidy DataFrame.
    Each row represents one *occurrence* of a repeated question.
    """
    rows = []
    for group_idx, group in enumerate(groups, start=1):
        for occ in group.occurrences:
            rows.append(
                {
                    "Group #": group_idx,
                    "Type": group.group_type.capitalize(),
                    "Similarity (%)": round(group.max_similarity, 1),
                    "Occurrences": group.count,
                    "Source PDF": occ.filename,
                    "Page": occ.page_number,
                    "Original Question": occ.original_text,
                    "Normalized Question": group.representative,
                }
            )
    return pd.DataFrame(rows)


def to_csv_bytes(groups: list[DuplicateGroup]) -> bytes:
    """
    Return a UTF-8-encoded CSV as bytes ready for st.download_button.
    """
    df = _groups_to_dataframe(groups)
    return df.to_csv(index=False).encode("utf-8")


def to_excel_bytes(groups: list[DuplicateGroup]) -> bytes:
    """
    Return an Excel workbook as bytes ready for st.download_button.
    Includes two sheets: 'Results' (full detail) and 'Summary' (group counts).
    """
    df = _groups_to_dataframe(groups)

    # Summary sheet: one row per group
    summary_rows = []
    for group_idx, group in enumerate(groups, start=1):
        summary_rows.append(
            {
                "Group #": group_idx,
                "Type": group.group_type.capitalize(),
                "Similarity (%)": round(group.max_similarity, 1),
                "Occurrences": group.count,
                "Representative Question": group.representative,
                "Source PDFs": ", ".join(
                    sorted({occ.filename for occ in group.occurrences})
                ),
            }
        )
    summary_df = pd.DataFrame(summary_rows)

    output = io.BytesIO()
    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        df.to_excel(writer, sheet_name="Results", index=False)
        summary_df.to_excel(writer, sheet_name="Summary", index=False)

        # Auto-size columns for readability
        for sheet_name in ["Results", "Summary"]:
            ws = writer.sheets[sheet_name]
            for col in ws.columns:
                max_len = max(
                    (len(str(cell.value)) for cell in col if cell.value is not None),
                    default=10,
                )
                ws.column_dimensions[col[0].column_letter].width = min(max_len + 4, 80)

    return output.getvalue()
