/**
 * pdfProcessor.ts
 * Extracts text from PDF buffers, parses questions, normalizes text,
 * and groups duplicates — all without AI or LLMs.
 */

import { createRequire } from "node:module";
const _require = createRequire(import.meta.url);
const pdfParse: (buf: Buffer) => Promise<{ text: string; numpages: number }> = _require("pdf-parse");
import crypto from "crypto";

// ---------------------------------------------------------------------------
// Hashing
// ---------------------------------------------------------------------------
export function hashBuffer(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

// ---------------------------------------------------------------------------
// PDF Extraction
// ---------------------------------------------------------------------------
export interface PageText {
  pageNumber: number;
  text: string;
}

export interface ExtractionResult {
  pages: PageText[];
  totalPages: number;
  isImageOnly: boolean;
  error?: string;
}

const IMAGE_ONLY_CHAR_THRESHOLD = 30;

export async function extractTextFromBuffer(buf: Buffer): Promise<ExtractionResult> {
  try {
    const data = await pdfParse(buf);
    const rawPages: string[] = data.text.split(/\f/); // form-feed splits pages

    const pages: PageText[] = rawPages.map((text, i) => ({
      pageNumber: i + 1,
      text: text.trim(),
    }));

    const totalChars = pages.reduce((s, p) => s + p.text.length, 0);
    const avgChars = pages.length > 0 ? totalChars / pages.length : 0;
    const isImageOnly = avgChars < IMAGE_ONLY_CHAR_THRESHOLD;

    return { pages, totalPages: data.numpages, isImageOnly };
  } catch (err: any) {
    return { pages: [], totalPages: 0, isImageOnly: false, error: String(err?.message ?? err) };
  }
}

// ---------------------------------------------------------------------------
// Question parsing
// ---------------------------------------------------------------------------
export interface ParsedQuestion {
  originalText: string;
  pageNumber: number;
  questionIndex: number;
}

const NUMBERED_START = /^(?:(?:Q(?:uestion)?\.?\s*)?\d{1,3}[.)]\s|\(\d{1,3}\)\s)/im;
const MIN_CHARS = 15;

function splitByPattern(text: string, pattern: RegExp): string[] {
  const lines = text.split(/\n/);
  const segments: string[] = [];
  let current: string[] = [];

  for (const line of lines) {
    if (pattern.test(line) && current.length > 0) {
      const seg = current.join("\n").trim();
      if (seg.length >= MIN_CHARS) segments.push(seg);
      current = [line];
    } else {
      current.push(line);
    }
  }
  if (current.length > 0) {
    const seg = current.join("\n").trim();
    if (seg.length >= MIN_CHARS) segments.push(seg);
  }
  return segments;
}

function splitByParagraphs(text: string): string[] {
  return text.split(/\n\s*\n/).map((s) => s.trim()).filter((s) => s.length >= MIN_CHARS);
}

export function parseQuestionsFromPages(pages: PageText[]): ParsedQuestion[] {
  const allQuestions: ParsedQuestion[] = [];
  let runningIndex = 0;

  for (const page of pages) {
    if (!page.text) continue;
    const hasNumbered = NUMBERED_START.test(page.text);
    const segments = hasNumbered
      ? splitByPattern(page.text, NUMBERED_START)
      : splitByParagraphs(page.text);

    for (const seg of segments) {
      if (seg.length >= MIN_CHARS) {
        allQuestions.push({
          originalText: seg,
          pageNumber: page.pageNumber,
          questionIndex: runningIndex++,
        });
      }
    }
  }
  return allQuestions;
}

// ---------------------------------------------------------------------------
// Normalization
// ---------------------------------------------------------------------------
const LEADING_LABEL = /^(?:q\.?\s*\d+|part\s+[a-z]|(?:\(?\s*[a-z]\s*[).])|(?:\(?\s*\d+\s*[).])\s)/gi;
const NUMBER_RE = /-?\b\d+(?:[.,]\d+)*\b/g;
const JUNK_PUNCT = /["""''`~&;:\\]/g;
const WHITESPACE = /\s+/g;

export function normalize(text: string): string {
  let s = text.trim().toLowerCase();
  for (let i = 0; i < 3; i++) s = s.replace(LEADING_LABEL, "").trim();
  s = s.replace(NUMBER_RE, "<NUM>");
  s = s.replace(JUNK_PUNCT, " ");
  s = s.replace(WHITESPACE, " ").trim();
  return s;
}

// ---------------------------------------------------------------------------
// Fuzzy matching — token sort ratio (like RapidFuzz)
// ---------------------------------------------------------------------------
function tokenSortRatio(a: string, b: string): number {
  const tokensA = a.split(/\s+/).sort().join(" ");
  const tokensB = b.split(/\s+/).sort().join(" ");
  return similarity(tokensA, tokensB);
}

function similarity(a: string, b: string): number {
  if (a === b) return 100;
  if (!a || !b) return 0;
  const longer = a.length > b.length ? a : b;
  const shorter = a.length > b.length ? b : a;
  const editDist = levenshtein(longer, shorter);
  return Math.round(((longer.length - editDist) / longer.length) * 100);
}

function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = temp;
    }
  }
  return dp[n];
}

// ---------------------------------------------------------------------------
// Duplicate detection — Union-Find based clustering
// ---------------------------------------------------------------------------
export interface Occurrence {
  questionId: number;
  originalText: string;
  filename: string;
  pageNumber: number;
}

export interface DuplicateGroup {
  id: number;
  representative: string;
  groupType: "exact" | "near";
  similarity: number;
  occurrenceCount: number;
  occurrences: Occurrence[];
}

class UnionFind {
  private parent: Map<string, string> = new Map();
  constructor(keys: string[]) {
    keys.forEach((k) => this.parent.set(k, k));
  }
  find(x: string): string {
    let root = x;
    while (this.parent.get(root) !== root) root = this.parent.get(root)!;
    // path compression
    let cur = x;
    while (cur !== root) {
      const next = this.parent.get(cur)!;
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  }
  union(x: string, y: string): void {
    const px = this.find(x), py = this.find(y);
    if (px !== py) this.parent.set(py, px);
  }
}

export interface RawQuestion {
  id: number;
  originalText: string;
  normalizedText: string;
  filename: string;
  pageNumber: number;
}

export function findDuplicates(
  questions: RawQuestion[],
  threshold: number = 85,
  includeExact: boolean = true,
  includeNear: boolean = true
): DuplicateGroup[] {
  if (!questions.length) return [];

  // Group by normalized text
  const exactMap = new Map<string, RawQuestion[]>();
  for (const q of questions) {
    if (!q.normalizedText) continue;
    if (!exactMap.has(q.normalizedText)) exactMap.set(q.normalizedText, []);
    exactMap.get(q.normalizedText)!.push(q);
  }

  const uniqueNorms = Array.from(exactMap.keys());
  const n = uniqueNorms.length;
  const uf = new UnionFind(uniqueNorms);
  const scores = new Map<string, number>();

  if (includeNear) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const score = tokenSortRatio(uniqueNorms[i], uniqueNorms[j]);
        if (score >= threshold) {
          const key = `${i}:${j}`;
          scores.set(key, score);
          uf.union(uniqueNorms[i], uniqueNorms[j]);
        }
      }
    }
  }

  // Group by cluster root
  const clusters = new Map<string, string[]>();
  for (const norm of uniqueNorms) {
    const root = uf.find(norm);
    if (!clusters.has(root)) clusters.set(root, []);
    clusters.get(root)!.push(norm);
  }

  const groups: DuplicateGroup[] = [];
  let groupId = 1;

  for (const [, members] of clusters) {
    const allOccs: Occurrence[] = [];
    for (const norm of members) {
      for (const q of exactMap.get(norm)!) {
        allOccs.push({ questionId: q.id, originalText: q.originalText, filename: q.filename, pageNumber: q.pageNumber });
      }
    }

    if (members.length === 1) {
      // Exact dup only
      if (allOccs.length > 1 && includeExact) {
        groups.push({ id: groupId++, representative: members[0], groupType: "exact", similarity: 100, occurrenceCount: allOccs.length, occurrences: allOccs });
      }
    } else {
      // Near dup cluster
      if (!includeNear) continue;
      if (allOccs.length < 2) continue;
      let maxScore = 0;
      for (let i = 0; i < members.length; i++) {
        for (let j = i + 1; j < members.length; j++) {
          const idxI = uniqueNorms.indexOf(members[i]);
          const idxJ = uniqueNorms.indexOf(members[j]);
          const key = idxI < idxJ ? `${idxI}:${idxJ}` : `${idxJ}:${idxI}`;
          const s = scores.get(key) ?? tokenSortRatio(members[i], members[j]);
          if (s > maxScore) maxScore = s;
        }
      }
      groups.push({ id: groupId++, representative: members[0], groupType: "near", similarity: maxScore, occurrenceCount: allOccs.length, occurrences: allOccs });
    }
  }

  return groups.sort((a, b) => b.occurrenceCount - a.occurrenceCount || a.representative.localeCompare(b.representative));
}
