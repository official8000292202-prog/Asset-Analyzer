import { useRoute } from "wouter";
import { Layers } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  const [match] = useRoute("/404");

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-background text-foreground">
      <div className="text-center flex flex-col items-center max-w-md px-6">
        <Layers className="w-16 h-16 text-primary mb-6 opacity-20" />
        <h1 className="text-2xl font-bold font-mono tracking-tight mb-2">
          404 // Target Not Found
        </h1>
        <p className="text-sm text-muted-foreground mb-8">
          The requested system endpoint does not exist. Ensure your route is configured correctly.
        </p>
        <Button asChild variant="outline">
          <a href="/">Return to Dashboard</a>
        </Button>
      </div>
    </div>
  );
}
