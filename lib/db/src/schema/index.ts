import { pgTable, serial, text, integer, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const pdfFiles = pgTable("pdf_files", {
  id: serial("id").primaryKey(),
  filename: text("filename").notNull(),
  fileHash: text("file_hash").notNull().unique(),
  pageCount: integer("page_count").notNull().default(0),
  scannedAt: timestamp("scanned_at").notNull().defaultNow(),
});

export const questions = pgTable("questions", {
  id: serial("id").primaryKey(),
  pdfId: integer("pdf_id").notNull().references(() => pdfFiles.id, { onDelete: "cascade" }),
  originalText: text("original_text").notNull(),
  normalizedText: text("normalized_text").notNull(),
  pageNumber: integer("page_number").notNull(),
  questionIndex: integer("question_index").notNull(),
});

export const insertPdfFileSchema = createInsertSchema(pdfFiles).omit({ id: true, scannedAt: true });
export const insertQuestionSchema = createInsertSchema(questions).omit({ id: true });

export type PdfFile = typeof pdfFiles.$inferSelect;
export type InsertPdfFile = z.infer<typeof insertPdfFileSchema>;
export type Question = typeof questions.$inferSelect;
export type InsertQuestion = z.infer<typeof insertQuestionSchema>;
