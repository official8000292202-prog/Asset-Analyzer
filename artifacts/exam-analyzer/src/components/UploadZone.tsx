import { useState, useCallback, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListPdfs,
  useDeletePdf,
  useClearAllPdfs,
  getListPdfsQueryKey,
  getGetStatsQueryKey,
  getGetAnalysisQueryKey,
  type UploadLog,
} from "@workspace/api-client-react";
import { UploadCloud, FileText, Trash2, AlertCircle, FileWarning, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const BATCH_SIZE = 10;

interface UploadState {
  active: boolean;
  total: number;
  done: number;
  currentBatch: string[];
}

async function uploadBatch(files: File[], baseUrl: string): Promise<{ logs: UploadLog[]; processed: number; skipped: number; errors: number }> {
  const formData = new FormData();
  files.forEach((f) => formData.append("files", f));
  const res = await fetch(`${baseUrl}api/pdfs/upload`, { method: "POST", body: formData });
  if (!res.ok) {
    const text = await res.text().catch(() => "Unknown error");
    throw new Error(`Server error ${res.status}: ${text}`);
  }
  return res.json();
}

export function UploadZone() {
  const [dragActive, setDragActive] = useState(false);
  const [logs, setLogs] = useState<UploadLog[]>([]);
  const [uploadState, setUploadState] = useState<UploadState>({ active: false, total: 0, done: 0, currentBatch: [] });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();

  const { data: pdfs = [], isLoading: isLoadingPdfs } = useListPdfs();

  const deleteMutation = useDeletePdf({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListPdfsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetAnalysisQueryKey() });
      },
    },
  });

  const clearAllMutation = useClearAllPdfs({
    mutation: {
      onSuccess: () => {
        setLogs([]);
        queryClient.invalidateQueries({ queryKey: getListPdfsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetAnalysisQueryKey() });
      },
    },
  });

  const runUpload = useCallback(async (allFiles: File[]) => {
    if (!allFiles.length) return;

    const baseUrl = import.meta.env.BASE_URL as string;
    const total = allFiles.length;
    setUploadState({ active: true, total, done: 0, currentBatch: [] });
    setLogs([]);

    const batches: File[][] = [];
    for (let i = 0; i < allFiles.length; i += BATCH_SIZE) {
      batches.push(allFiles.slice(i, i + BATCH_SIZE));
    }

    let done = 0;
    for (const batch of batches) {
      setUploadState((s) => ({ ...s, currentBatch: batch.map((f) => f.name) }));
      try {
        const result = await uploadBatch(batch, baseUrl);
        done += batch.length;
        setUploadState((s) => ({ ...s, done }));
        setLogs((prev) => [...result.logs, ...prev]);

        // Refresh workspace list after each batch so user sees progress
        queryClient.invalidateQueries({ queryKey: getListPdfsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() });
      } catch (err: any) {
        done += batch.length;
        setUploadState((s) => ({ ...s, done }));
        const errorLogs: UploadLog[] = batch.map((f) => ({
          filename: f.name,
          status: "error",
          message: err?.message ?? "Upload failed",
          questionCount: null,
        }));
        setLogs((prev) => [...errorLogs, ...prev]);
      }
    }

    // Final refresh
    queryClient.invalidateQueries({ queryKey: getListPdfsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetAnalysisQueryKey() });
    setUploadState({ active: false, total: 0, done: 0, currentBatch: [] });

    // Reset file input so same files can be re-uploaded if needed
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, [queryClient]);

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(e.type === "dragenter" || e.type === "dragover");
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type === "application/pdf" || f.name.endsWith(".pdf"));
    if (files.length > 0) runUpload(files);
  }, [runUpload]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).filter((f) => f.type === "application/pdf" || f.name.endsWith(".pdf"));
    if (files.length > 0) runUpload(files);
  };

  const pct = uploadState.total > 0 ? Math.round((uploadState.done / uploadState.total) * 100) : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 space-y-4">
        {/* Drop zone */}
        <div
          className={cn(
            "relative border-2 border-dashed rounded-xl p-10 flex flex-col items-center justify-center text-center transition-colors overflow-hidden",
            dragActive ? "border-primary bg-primary/5" : "border-border bg-card/30 hover:bg-card/50",
            uploadState.active && "pointer-events-none"
          )}
          onDragEnter={handleDrag}
          onDragLeave={handleDrag}
          onDragOver={handleDrag}
          onDrop={handleDrop}
        >
          {uploadState.active ? (
            <div className="w-full max-w-xs flex flex-col items-center gap-4">
              <div className="text-2xl font-bold tabular-nums text-primary">
                {pct}%
              </div>
              <Progress value={pct} className="w-full h-2" />
              <div className="text-sm text-muted-foreground font-mono">
                {uploadState.done} of {uploadState.total} files processed
              </div>
              {uploadState.currentBatch.length > 0 && (
                <div className="text-xs text-muted-foreground/70 truncate max-w-full">
                  Processing: {uploadState.currentBatch[0]}{uploadState.currentBatch.length > 1 ? ` +${uploadState.currentBatch.length - 1} more` : ""}
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="p-4 bg-muted rounded-full mb-4">
                <UploadCloud className="w-8 h-8 text-muted-foreground" />
              </div>
              <h3 className="text-lg font-semibold mb-2">Upload Exam PDFs</h3>
              <p className="text-sm text-muted-foreground mb-6 max-w-sm">
                Drag and drop your exam files here, or click to browse. Supports up to 110+ files at once.
              </p>
              <Button onClick={() => fileInputRef.current?.click()}>
                Browse Files
              </Button>
            </>
          )}
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            multiple
            accept=".pdf,application/pdf"
            onChange={handleFileChange}
          />
        </div>

        {/* Scan log */}
        {logs.length > 0 && (
          <Card className="bg-card">
            <div className="px-4 py-3 border-b border-border flex items-center justify-between">
              <h4 className="font-medium text-sm">Scan Results</h4>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="font-mono text-emerald-400 border-emerald-400/30">
                  {logs.filter((l) => l.status === "success").length} ok
                </Badge>
                {logs.filter((l) => l.status === "skipped").length > 0 && (
                  <Badge variant="outline" className="font-mono text-muted-foreground">
                    {logs.filter((l) => l.status === "skipped").length} skipped
                  </Badge>
                )}
                {logs.filter((l) => l.status === "error" || l.status === "image_only").length > 0 && (
                  <Badge variant="outline" className="font-mono text-rose-400 border-rose-400/30">
                    {logs.filter((l) => l.status === "error" || l.status === "image_only").length} failed
                  </Badge>
                )}
              </div>
            </div>
            <div className="max-h-52 overflow-y-auto p-2 space-y-1 font-mono text-xs">
              {logs.map((log, i) => (
                <div key={i} className="flex items-start gap-2 p-2 rounded hover:bg-muted/50">
                  {log.status === "success" && <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />}
                  {log.status === "image_only" && <FileWarning className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />}
                  {log.status === "error" && <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />}
                  {log.status === "skipped" && <AlertCircle className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />}
                  <div className="flex-1 min-w-0">
                    <span className="font-semibold text-foreground mr-2 truncate block">{log.filename}</span>
                    <span className={cn(
                      log.status === "error" ? "text-rose-400" :
                      log.status === "image_only" ? "text-amber-400" :
                      log.status === "skipped" ? "text-slate-500" :
                      "text-emerald-400"
                    )}>
                      {log.message}{log.questionCount ? ` — ${log.questionCount} questions` : ""}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      {/* Workspace panel */}
      <div className="lg:col-span-1">
        <Card className="h-full flex flex-col min-h-[200px]">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <h4 className="font-medium text-sm">
              Workspace
              {pdfs.length > 0 && (
                <span className="ml-2 text-xs text-muted-foreground font-mono">({pdfs.length})</span>
              )}
            </h4>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10"
              onClick={() => clearAllMutation.mutate()}
              disabled={pdfs.length === 0 || clearAllMutation.isPending}
            >
              Clear All
            </Button>
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            {isLoadingPdfs ? (
              <div className="p-4 text-center text-sm text-muted-foreground">Loading...</div>
            ) : pdfs.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted-foreground flex flex-col items-center gap-2">
                <FileText className="w-8 h-8 opacity-20" />
                <p>No PDFs in workspace</p>
              </div>
            ) : (
              <div className="space-y-1">
                {pdfs.map((pdf) => (
                  <div key={pdf.id} className="flex items-center justify-between p-2 rounded-md hover:bg-muted/50 group">
                    <div className="flex items-center gap-2 overflow-hidden">
                      <FileText className="w-4 h-4 text-primary shrink-0" />
                      <span className="text-sm truncate font-medium">{pdf.filename}</span>
                    </div>
                    <div className="flex items-center gap-2 pl-2 shrink-0">
                      <span className="text-xs text-muted-foreground font-mono bg-muted px-1.5 py-0.5 rounded">
                        {pdf.questionCount}Q
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-rose-400 hover:bg-rose-500/10"
                        onClick={() => deleteMutation.mutate({ id: pdf.id })}
                        disabled={deleteMutation.isPending}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
