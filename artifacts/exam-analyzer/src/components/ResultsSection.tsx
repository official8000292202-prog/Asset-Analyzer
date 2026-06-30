import { useState, useEffect, useRef } from "react";
import { useGetAnalysis } from "@workspace/api-client-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Search, Download, Filter, FileText, AlertCircle, Copy } from "lucide-react";

export function ResultsSection() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [type, setType] = useState<'all' | 'exact' | 'near'>('all');
  const [threshold, setThreshold] = useState(85);
  const [debouncedThreshold, setDebouncedThreshold] = useState(85);
  const [minOccurrences, setMinOccurrences] = useState(2);

  // Debounce search and threshold
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setDebouncedSearch(search);
      setDebouncedThreshold(threshold);
    }, 400);
    return () => clearTimeout(timerRef.current);
  }, [search, threshold]);

  const { data: groups = [], isLoading } = useGetAnalysis({
    threshold: debouncedThreshold,
    type,
    search: debouncedSearch || undefined,
    minOccurrences
  });

  const exportUrl = `${import.meta.env.BASE_URL}api/analysis/export?threshold=${debouncedThreshold}`;

  return (
    <Card className="flex flex-col flex-1 min-h-[500px] border-border bg-card">
      {/* Filter Bar */}
      <div className="p-4 border-b border-border bg-muted/20 flex flex-col md:flex-row gap-4 items-start md:items-center justify-between">
        <div className="flex flex-col sm:flex-row gap-4 w-full md:w-auto flex-1">
          <div className="relative max-w-sm flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input 
              placeholder="Search question text..." 
              className="pl-9 bg-background/50 border-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          
          <div className="flex items-center gap-2 bg-background/50 border border-input rounded-md p-1">
            <button 
              className={`px-3 py-1 text-xs font-medium rounded-sm transition-colors ${type === 'all' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              onClick={() => setType('all')}
            >
              All
            </button>
            <button 
              className={`px-3 py-1 text-xs font-medium rounded-sm transition-colors ${type === 'exact' ? 'bg-rose-500 text-white' : 'text-muted-foreground hover:text-foreground'}`}
              onClick={() => setType('exact')}
            >
              Exact
            </button>
            <button 
              className={`px-3 py-1 text-xs font-medium rounded-sm transition-colors ${type === 'near' ? 'bg-amber-500 text-white' : 'text-muted-foreground hover:text-foreground'}`}
              onClick={() => setType('near')}
            >
              Near
            </button>
          </div>
        </div>

        <div className="flex items-center gap-6 w-full md:w-auto">
          <div className="flex items-center gap-3 flex-1 md:w-48">
            <div className="text-xs font-medium text-muted-foreground whitespace-nowrap">
              Match: <span className="font-mono text-foreground">{threshold}%</span>
            </div>
            <Slider 
              min={80} 
              max={100} 
              step={1} 
              value={threshold} 
              onChange={(e) => setThreshold(Number(e.target.value))} 
            />
          </div>
          
          <Button asChild variant="outline" size="sm" className="gap-2 shrink-0">
            <a href={exportUrl} target="_blank" rel="noopener noreferrer">
              <Download className="w-4 h-4" />
              Export CSV
            </a>
          </Button>
        </div>
      </div>

      {/* Results List */}
      <div className="flex-1 p-4 md:p-6 bg-background/30 overflow-y-auto">
        {isLoading ? (
          <div className="space-y-4">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-24 bg-muted/50 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : groups.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-muted-foreground space-y-3 py-12">
            <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mb-2">
              <Filter className="w-6 h-6 opacity-50" />
            </div>
            <p className="font-medium text-foreground">No duplicates found</p>
            <p className="text-sm max-w-sm">Try lowering the similarity threshold or uploading more exams to find overlapping questions.</p>
          </div>
        ) : (
          <Accordion type="multiple" className="space-y-4">
            {groups.map((group) => (
              <AccordionItem key={group.id} value={group.id.toString()} className="border border-border rounded-lg bg-card overflow-hidden data-[state=open]:border-primary/50 transition-colors">
                <AccordionTrigger className="hover:bg-transparent px-5 py-4">
                  <div className="flex items-start gap-4 text-left w-full pr-4">
                    <div className="shrink-0 flex flex-col gap-2 mt-0.5">
                      {group.groupType === 'exact' ? (
                        <Badge variant="exact">Exact Match</Badge>
                      ) : (
                        <Badge variant="near">{group.similarity.toFixed(1)}% Match</Badge>
                      )}
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-mono bg-muted/50 px-2 py-1 rounded w-fit">
                        <Copy className="w-3 h-3" />
                        {group.occurrenceCount} instances
                      </div>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium leading-relaxed line-clamp-2 text-foreground/90 font-serif">
                        {group.representative}
                      </p>
                    </div>
                  </div>
                </AccordionTrigger>
                
                <AccordionContent className="bg-muted/10 border-t border-border p-0">
                  <div className="divide-y divide-border/50">
                    {group.occurrences.map((occ, idx) => (
                      <div key={idx} className="p-4 md:p-5 flex flex-col md:flex-row gap-4 hover:bg-muted/20 transition-colors">
                        <div className="md:w-48 shrink-0 flex flex-col gap-2 border-r border-transparent md:border-border/50 pr-4">
                          <div className="flex items-center gap-2 text-xs font-medium text-primary bg-primary/10 px-2 py-1 rounded w-fit">
                            <FileText className="w-3.5 h-3.5" />
                            <span className="truncate max-w-[120px]">{occ.filename}</span>
                          </div>
                          <span className="text-xs text-muted-foreground font-mono ml-1">
                            Page {occ.pageNumber} • ID {occ.questionId}
                          </span>
                        </div>
                        <div className="flex-1">
                          <p className="text-sm text-foreground/80 leading-relaxed font-serif bg-background p-3 rounded border border-border/40">
                            {occ.originalText}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        )}
      </div>
    </Card>
  );
}
