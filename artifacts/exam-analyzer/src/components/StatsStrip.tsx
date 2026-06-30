import { useGetStats } from "@workspace/api-client-react";
import { Card } from "@/components/ui/card";
import { FileText, Database, Fingerprint, Copy, Layers } from "lucide-react";

export function StatsStrip() {
  const { data: stats, isLoading } = useGetStats();

  const metrics = [
    { 
      label: "PDFs Scanned", 
      value: stats?.totalPdfs ?? 0, 
      icon: FileText,
      color: "text-blue-400",
      bg: "bg-blue-400/10"
    },
    { 
      label: "Questions Extracted", 
      value: stats?.totalQuestions ?? 0, 
      icon: Database,
      color: "text-indigo-400",
      bg: "bg-indigo-400/10"
    },
    { 
      label: "Unique Questions", 
      value: stats?.uniqueQuestions ?? 0, 
      icon: Fingerprint,
      color: "text-emerald-400",
      bg: "bg-emerald-400/10"
    },
    { 
      label: "Repeated Occurrences", 
      value: stats?.repeatedQuestions ?? 0, 
      icon: Copy,
      color: "text-amber-400",
      bg: "bg-amber-400/10"
    },
    { 
      label: "Duplicate Groups", 
      value: stats?.duplicateGroups ?? 0, 
      icon: Layers,
      color: "text-rose-400",
      bg: "bg-rose-400/10"
    },
  ];

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
      {metrics.map((metric, i) => {
        const Icon = metric.icon;
        return (
          <Card key={i} className="p-4 flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <div className={`p-2 rounded-lg ${metric.bg} ${metric.color}`}>
                <Icon className="w-4 h-4" />
              </div>
              <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{metric.label}</span>
            </div>
            <div>
              {isLoading ? (
                <div className="h-8 w-16 bg-muted animate-pulse rounded" />
              ) : (
                <span className="text-3xl font-bold font-mono tracking-tight">{metric.value}</span>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}
