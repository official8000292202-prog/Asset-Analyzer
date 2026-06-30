import { Router } from "express";
import multer from "multer";
import { db } from "@workspace/db";
import { pdfFiles, questions } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import {
  hashBuffer,
  extractTextFromBuffer,
  parseQuestionsFromPages,
  normalize,
} from "../lib/pdfProcessor";

async function questionCount(pdfId: number): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(questions)
    .where(eq(questions.pdfId, pdfId));
  return row?.count ?? 0;
}

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

// GET /pdfs
router.get("/pdfs", async (req, res) => {
  const files = await db
    .select({
      id: pdfFiles.id,
      filename: pdfFiles.filename,
      fileHash: pdfFiles.fileHash,
      pageCount: pdfFiles.pageCount,
      scannedAt: pdfFiles.scannedAt,
      questionCount: sql<number>`(SELECT COUNT(*) FROM questions WHERE pdf_id = ${pdfFiles.id})::int`,
    })
    .from(pdfFiles)
    .orderBy(pdfFiles.scannedAt);
  res.json(files.map((f) => ({ ...f, scannedAt: f.scannedAt.toISOString() })));
});

// DELETE /pdfs  (clear all)
router.delete("/pdfs", async (req, res) => {
  await db.delete(questions);
  await db.delete(pdfFiles);
  res.json({ message: "All data cleared" });
});

// DELETE /pdfs/:id
router.delete("/pdfs/:id", async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id) || id <= 0) {
    res.status(400).json({ error: "Invalid PDF id" });
    return;
  }
  try {
    const existing = await db.select().from(pdfFiles).where(eq(pdfFiles.id, id));
    if (!existing.length) {
      res.status(404).json({ error: "PDF not found" });
      return;
    }
    await db.delete(pdfFiles).where(eq(pdfFiles.id, id));
    res.json({ message: "Deleted" });
  } catch (err) {
    req.log.error({ err }, "Failed to delete PDF");
    res.status(500).json({ error: "Failed to delete PDF" });
  }
});

// POST /pdfs/upload
router.post("/pdfs/upload", upload.array("files"), async (req, res) => {
  const files = req.files as Express.Multer.File[] | undefined;
  if (!files || files.length === 0) {
    res.status(400).json({ error: "No files provided" });
    return;
  }

  const logs: Array<{ filename: string; status: string; message: string; questionCount: number | null }> = [];
  let processed = 0, skipped = 0, errors = 0;

  for (const file of files) {
    const filename = file.originalname;
    const hash = hashBuffer(file.buffer);

    try {
      // Check if already scanned (same hash AND has questions — re-process ghost records with 0 questions)
      const existing = await db.select().from(pdfFiles).where(eq(pdfFiles.fileHash, hash));
      if (existing.length > 0) {
        const qCount = await questionCount(existing[0].id);
        if (qCount > 0) {
          logs.push({ filename, status: "skipped", message: "Already scanned (same content)", questionCount: qCount });
          skipped++;
          continue;
        }
        // Ghost record — delete and re-process
        await db.delete(pdfFiles).where(eq(pdfFiles.fileHash, hash));
      }

      // Extract text
      const extraction = await extractTextFromBuffer(file.buffer);
      if (extraction.error) {
        logs.push({ filename, status: "error", message: `Cannot read PDF: ${extraction.error}`, questionCount: null });
        errors++;
        continue;
      }
      if (extraction.isImageOnly) {
        logs.push({ filename, status: "image_only", message: "Scanned/image-only PDF — no text layer. OCR required.", questionCount: null });
        errors++;
        continue;
      }

      // Parse questions
      const parsed = parseQuestionsFromPages(extraction.pages);
      if (parsed.length === 0) {
        logs.push({ filename, status: "error", message: "No questions found in this PDF", questionCount: 0 });
        errors++;
        continue;
      }

      // Remove any old record with same filename (different content)
      await db.delete(pdfFiles).where(eq(pdfFiles.filename, filename));

      // Insert PDF record
      const [pdfRecord] = await db
        .insert(pdfFiles)
        .values({ filename, fileHash: hash, pageCount: extraction.totalPages })
        .returning();

      // Insert questions in chunks — avoid PostgreSQL's 65535 parameter limit
      // 5 columns per row → safe chunk = 1000
      const rows = parsed.map((q) => ({
        pdfId: pdfRecord.id,
        originalText: q.originalText,
        normalizedText: normalize(q.originalText),
        pageNumber: q.pageNumber,
        questionIndex: q.questionIndex,
      }));
      const CHUNK = 1000;
      for (let i = 0; i < rows.length; i += CHUNK) {
        await db.insert(questions).values(rows.slice(i, i + CHUNK));
      }

      logs.push({ filename, status: "success", message: `${parsed.length} questions extracted`, questionCount: parsed.length });
      processed++;
    } catch (err: any) {
      req.log.error({ err, filename }, "Failed to process PDF");
      logs.push({ filename, status: "error", message: `Processing failed: ${err?.message ?? "Unknown error"}`, questionCount: null });
      errors++;
    }
  }

  res.json({ processed, skipped, errors, logs });
});

export default router;
