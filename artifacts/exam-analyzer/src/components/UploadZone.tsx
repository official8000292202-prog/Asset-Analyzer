import { useState, useCallback, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { 
  useListPdfs, 
  useDeletePdf, 
  useClearAllPdfs,
  getListPdfsQueryKey,
  getGetStatsQueryKey,
  getGetAnalysisQueryKey,
  type UploadLog
} from "@workspace/api-client-react";
import { UploadCloud, FileText, Trash2, AlertCircle, FileWarning, CheckCircle2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";

export function UploadZone() {
  const [dragActive, setDragActive] = useState(false);
  const [logs, setLogs] = useState<UploadLog[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: pdfs = [], isLoading: isLoadingPdfs } = useListPdfs();

  const uploadMutation = useMutation({
    mutationFn: async (files: File[]) => {
      const formData = new FormData();
      files.forEach((f) => formData.append("files", f));
      const res = await fetch(`${import.meta.env.BASE_URL}api/pdfs/upload`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) throw new Error("Upload failed");
      return res.json();
    },
    onSuccess: (data) => {
      setLogs((prev) => [...data.logs, ...prev]);
      queryClient.invalidateQueries({ queryKey: getListPdfsQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetAnalysisQueryKey() });
      toast({
        title: "Analysis complete",
        description: `Processed ${data.processed} PDFs successfully.`,
      });
    },
    onError: () => {
      toast({
        title: "Upload Error",
        description: "Failed to upload files. Please try again.",
        variant: "destructive",
      });
    }
  });

  const deleteMutation = useDeletePdf({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListPdfsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetAnalysisQueryKey() });
      }
    }
  });

  const clearAllMutation = useClearAllPdfs({
    mutation: {
      onSuccess: () => {
        setLogs([]);
        queryClient.invalidateQueries({ queryKey: getListPdfsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetAnalysisQueryKey() });
      }
    }
  });

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const files = Array.from(e.dataTransfer.files).filter(f => f.type === "application/pdf");
      if (files.length > 0) {
        uploadMutation.mutate(files);
      }
    }
  }, [uploadMutation]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const files = Array.from(e.target.files).filter(f => f.type === "application/pdf");
      if (files.length > 0) {
        uploadMutation.mutate(files);
      }
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 space-y-4">
        <div 
          className={cn(
            "relative border-2 border-dashed rounded-xl p-10 flex flex-col items-center justify-center text-center transition-colors overflow-hidden",
            dragActive ? "border-primary bg-primary/5" : "border-border bg-card/30 hover:bg-card/50",
            uploadMutation.isPending && "pointer-events-none opacity-80"
          )}
          onDragEnter={handleDrag}
          onDragLeave={handleDrag}
          onDragOver={handleDrag}
          onDrop={handleDrop}
        >
          {uploadMutation.isPending && (
            <div className="absolute inset-0 bg-background/80 backdrop-blur-sm z-10 flex flex-col items-center justify-center space-y-4">
              <RefreshCw className="w-8 h-8 text-primary animate-spin" />
              <div className="font-mono text-sm font-medium">Processing files...</div>
              <Progress value={45} className="w-48" />
            </div>
          )}
          <div className="p-4 bg-muted rounded-full mb-4">
            <UploadCloud className="w-8 h-8 text-muted-foreground" />
          </div>
          <h3 className="text-lg font-semibold mb-2">Upload Exam PDFs</h3>
          <p className="text-sm text-muted-foreground mb-6 max-w-sm">
            Drag and drop your exam files here, or click to browse. The analysis will refresh automatically.
          </p>
          <Button onClick={() => fileInputRef.current?.click()}>
            Browse Files
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            multiple
            accept=".pdf,application/pdf"
            onChange={handleFileChange}
          />
        </div>

        {logs.length > 0 && (
          <Card className="bg-card">
            <div className="px-4 py-3 border-b border-border flex items-center justify-between">
              <h4 className="font-medium text-sm">Scan Logs</h4>
              <Badge variant="outline" className="font-mono">{logs.length} entries</Badge>
            </div>
            <div className="max-h-48 overflow-y-auto p-2 space-y-1 font-mono text-xs">
              {logs.map((log, i) => (
                <div key={i} className="flex items-start gap-2 p-2 rounded hover:bg-muted/50">
                  {log.status === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />}
                  {log.status === 'image_only' && <FileWarning className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />}
                  {log.status === 'error' && <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />}
                  {log.status === 'skipped' && <AlertCircle className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />}
                  <div className="flex-1 min-w-0">
                    <span className="font-semibold text-foreground mr-2 truncate block sm:inline">{log.filename}</span>
                    <span className={cn(
                      log.status === 'error' ? "text-rose-400" : 
                      log.status === 'image_only' ? "text-amber-400" : 
                      "text-muted-foreground"
                    )}>
                      {log.message} {log.questionCount ? `(${log.questionCount} Qs)` : ''}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      <div className="lg:col-span-1">
        <Card className="h-full flex flex-col">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <h4 className="font-medium text-sm">Workspace</h4>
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
                    <div className="flex items-center gap-3 pl-2">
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
