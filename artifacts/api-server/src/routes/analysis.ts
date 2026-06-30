import { Router } from "express";
import { db } from "@workspace/db";
import { pdfFiles, questions } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { findDuplicates } from "../lib/pdfProcessor";

const router = Router();

// GET /stats
router.get("/stats", async (req, res) => {
  const [pdfCount] = await db.select({ count: sql<number>`COUNT(*)::int` }).from(pdfFiles);
  const [qCount] = await db.select({ count: sql<number>`COUNT(*)::int` }).from(questions);

  const threshold = 85;
  const allQs = await getAllQuestionsWithFilename();
  const groups = findDuplicates(allQs, threshold, true, true);
  const repeatedIds = new Set(groups.flatMap((g) => g.occurrences.map((o) => o.questionId)));

  res.json({
    totalPdfs: pdfCount.count,
    totalQuestions: qCount.count,
    uniqueQuestions: qCount.count - repeatedIds.size,
    repeatedQuestions: repeatedIds.size,
    duplicateGroups: groups.length,
  });
});

// GET /analysis
router.get("/analysis", async (req, res) => {
  const threshold = Math.min(100, Math.max(80, parseInt(String(req.query.threshold ?? "85"), 10)));
  const type = String(req.query.type ?? "all");
  const search = String(req.query.search ?? "").toLowerCase().trim();
  const minOccurrences = Math.max(2, parseInt(String(req.query.minOccurrences ?? "2"), 10));

  const includeExact = type === "all" || type === "exact";
  const includeNear = type === "all" || type === "near";

  const allQs = await getAllQuestionsWithFilename();
  let groups = findDuplicates(allQs, threshold, includeExact, includeNear);

  // Filter by search
  if (search) {
    groups = groups.filter(
      (g) =>
        g.representative.includes(search) ||
        g.occurrences.some((o) => o.filename.toLowerCase().includes(search) || o.originalText.toLowerCase().includes(search))
    );
  }
  // Filter by min occurrences
  groups = groups.filter((g) => g.occurrenceCount >= minOccurrences);

  res.json(groups);
});

// GET /analysis/export  (CSV)
router.get("/analysis/export", async (req, res) => {
  const threshold = Math.min(100, Math.max(80, parseInt(String(req.query.threshold ?? "85"), 10)));
  const allQs = await getAllQuestionsWithFilename();
  const groups = findDuplicates(allQs, threshold, true, true);

  const rows = ["Group,Type,Similarity,Occurrences,Source PDF,Page,Original Question"];
  for (const g of groups) {
    for (const occ of g.occurrences) {
      const safeText = `"${occ.originalText.replace(/"/g, '""').replace(/\n/g, " ")}"`;
      rows.push(`${g.id},${g.groupType},${g.similarity},${g.occurrenceCount},"${occ.filename}",${occ.pageNumber},${safeText}`);
    }
  }

  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=exam_duplicates.csv");
  res.send(rows.join("\n"));
});

async function getAllQuestionsWithFilename() {
  const rows = await db
    .select({
      id: questions.id,
      originalText: questions.originalText,
      normalizedText: questions.normalizedText,
      pageNumber: questions.pageNumber,
      filename: pdfFiles.filename,
    })
    .from(questions)
    .innerJoin(pdfFiles, eq(questions.pdfId, pdfFiles.id));
  return rows;
}

export default router;
