import { UploadZone } from "@/components/UploadZone";
import { StatsStrip } from "@/components/StatsStrip";
import { ResultsSection } from "@/components/ResultsSection";
import { Layers } from "lucide-react";

export default function Home() {
  return (
    <div className="min-h-[100dvh] w-full bg-background text-foreground flex flex-col font-sans">
      <header className="border-b border-border bg-card/50 backdrop-blur-sm sticky top-0 z-10 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="bg-primary/20 p-2 rounded-md border border-primary/30 text-primary">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold leading-tight tracking-tight">Exam PDF Analyzer</h1>
            <p className="text-xs text-muted-foreground font-mono">v1.4.0-stable</p>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 md:px-6 py-8 flex flex-col gap-8">
        <UploadZone />
        <StatsStrip />
        <ResultsSection />
      </main>
      
      <footer className="border-t border-border py-6 mt-auto text-center text-xs text-muted-foreground font-mono">
        System active. Data is transient and stored locally per session.
      </footer>
    </div>
  );
}
