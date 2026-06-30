"""
matcher.py
----------
Groups questions into exact and near-duplicate clusters.

Two questions are considered:
- **Exact duplicates**  : their normalized text is identical.
- **Near duplicates**   : their RapidFuzz token-sort-ratio >= threshold.

Near-duplicate clustering uses Union-Find so that transitive chains
(A~B, B~C even if A!~C) are correctly grouped together.

Returns a list of DuplicateGroup objects, each containing all occurrences
of a question group that appear more than once.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from rapidfuzz import fuzz


@dataclass
class Occurrence:
    db_id: int               # DB primary key — unique across all questions
    original_text: str
    filename: str
    page_number: int
    question_index: int


@dataclass
class DuplicateGroup:
    representative: str          # normalized text used as group key
    occurrences: list[Occurrence] = field(default_factory=list)
    max_similarity: float = 100.0  # 100 for exact; fuzzy score otherwise
    group_type: str = "exact"    # "exact" or "near"

    @property
    def count(self) -> int:
        return len(self.occurrences)


# ---------------------------------------------------------------------------
# Union-Find helpers (for transitive near-duplicate clustering)
# ---------------------------------------------------------------------------

class _UnionFind:
    def __init__(self, keys: list[str]) -> None:
        self._parent: dict[str, str] = {k: k for k in keys}

    def find(self, x: str) -> str:
        while self._parent[x] != x:
            self._parent[x] = self._parent[self._parent[x]]  # path compression
            x = self._parent[x]
        return x

    def union(self, x: str, y: str) -> None:
        px, py = self.find(x), self.find(y)
        if px != py:
            self._parent[py] = px


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def find_duplicates(
    questions: list[dict],
    threshold: float = 85.0,
    include_exact: bool = True,
    include_near: bool = True,
) -> list[DuplicateGroup]:
    """
    Detect duplicate and near-duplicate questions.

    Args:
        questions:     List of dicts with keys:
                           id, original_text, normalized_text,
                           filename, page_number, question_index
        threshold:     Minimum RapidFuzz similarity score (0-100) for
                       two questions to be considered near-duplicates.
        include_exact: Include exact-match groups.
        include_near:  Include near-duplicate groups (fuzzy).

    Returns:
        Sorted list of DuplicateGroup (highest occurrence count first).
    """
    if not questions:
        return []

    # -----------------------------------------------------------------------
    # Step 1: Group questions by normalized text (exact match)
    # -----------------------------------------------------------------------
    # norm_text → list of Occurrence
    exact_map: dict[str, list[Occurrence]] = defaultdict(list)
    for q in questions:
        norm = q.get("normalized_text", "")
        if not norm:
            continue
        exact_map[norm].append(
            Occurrence(
                db_id=q["id"],
                original_text=q["original_text"],
                filename=q["filename"],
                page_number=q["page_number"],
                question_index=q["question_index"],
            )
        )

    # Unique normalized texts
    unique_norms = list(exact_map.keys())
    n = len(unique_norms)

    # -----------------------------------------------------------------------
    # Step 2: Near-duplicate clustering via Union-Find
    #
    # We run this independently of the exact-dup check so that exact-dup
    # norms are not unfairly excluded from near-dup comparisons when
    # include_exact=False or when they also have near-dup siblings.
    # -----------------------------------------------------------------------
    uf = _UnionFind(unique_norms)
    similarity_scores: dict[tuple[str, str], float] = {}

    if include_near:
        for i in range(n):
            for j in range(i + 1, n):
                score = fuzz.token_sort_ratio(unique_norms[i], unique_norms[j])
                if score >= threshold:
                    key = (unique_norms[i], unique_norms[j])
                    similarity_scores[key] = score
                    uf.union(unique_norms[i], unique_norms[j])

    # -----------------------------------------------------------------------
    # Step 3: Build result groups
    # -----------------------------------------------------------------------
    # Cluster norms that ended up in the same Union-Find root
    clusters: dict[str, list[str]] = defaultdict(list)
    for norm in unique_norms:
        clusters[uf.find(norm)].append(norm)

    result: list[DuplicateGroup] = []

    for root, members in clusters.items():
        if len(members) == 1:
            # Single-norm cluster — only eligible as an exact dup
            norm = members[0]
            occs = exact_map[norm]
            if len(occs) > 1 and include_exact:
                result.append(
                    DuplicateGroup(
                        representative=norm,
                        occurrences=occs,
                        max_similarity=100.0,
                        group_type="exact",
                    )
                )
        else:
            # Multi-norm cluster — near-duplicate group
            if not include_near:
                # Still capture any exact dups within this cluster
                if include_exact:
                    for norm in members:
                        occs = exact_map[norm]
                        if len(occs) > 1:
                            result.append(
                                DuplicateGroup(
                                    representative=norm,
                                    occurrences=occs,
                                    max_similarity=100.0,
                                    group_type="exact",
                                )
                            )
                continue

            # Collect all occurrences across all norms in this cluster
            all_occs: list[Occurrence] = []
            for norm in members:
                all_occs.extend(exact_map[norm])

            if len(all_occs) < 2:
                continue

            # Max similarity = highest pairwise score within the cluster
            max_score = 0.0
            member_pairs = [(members[i], members[j]) for i in range(len(members)) for j in range(i+1, len(members))]
            for a, b in member_pairs:
                key = (a, b) if (a, b) in similarity_scores else (b, a)
                s = similarity_scores.get(key, fuzz.token_sort_ratio(a, b))
                if s > max_score:
                    max_score = s

            # Determine whether any exact dups are in this cluster
            has_exact = any(len(exact_map[m]) > 1 for m in members)
            group_type = "exact" if (has_exact and max_score == 100.0 and len(members) == 1) else "near"

            result.append(
                DuplicateGroup(
                    representative=members[0],  # use first norm as label
                    occurrences=all_occs,
                    max_similarity=max_score,
                    group_type=group_type,
                )
            )

    # Sort: most occurrences first, then alphabetically
    result.sort(key=lambda g: (-g.count, g.representative))
    return result


def compute_stats(questions: list[dict], groups: list[DuplicateGroup]) -> dict:
    """
    Return a summary statistics dictionary for display in the dashboard.
    Uses the DB primary key (id) to uniquely identify questions across
    all PDFs — avoids question_index collisions across different documents.
    """
    total_questions = len(questions)

    # Use DB id (unique per row) to count repeated questions
    repeated_db_ids: set[int] = set()
    for g in groups:
        for occ in g.occurrences:
            repeated_db_ids.add(occ.db_id)

    return {
        "total_questions": total_questions,
        "total_repeated": len(repeated_db_ids),
        "total_unique": total_questions - len(repeated_db_ids),
        "total_groups": len(groups),
    }
