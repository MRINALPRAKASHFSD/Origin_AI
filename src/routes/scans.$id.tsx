import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { getScan, deleteScan } from "@/lib/scans.functions";
import { getGuestToken } from "@/lib/guest";
import { buildMarkdownReport } from "@/lib/report";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  VERDICT_LABEL,
  type AnalysisResult,
  type Assessment,
  type Direction,
} from "@/lib/analysis";
import { BRAND } from "@/lib/brand";

export const Route = createFileRoute("/scans/$id")({
  ssr: false,
  head: () => ({
    meta: [
      { title: `Analysis report — ${BRAND.name}` },
      {
        name: "description",
        content: "Detailed AI-origin analysis report with passage-level evidence.",
      },
      { property: "og:title", content: `Analysis report — ${BRAND.name}` },
      { property: "og:description", content: "Detailed AI-origin analysis report." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ReportPage,
});

const segClass: Record<Assessment, string> = {
  ai: "bg-signal-ai/20 decoration-signal-ai",
  human: "bg-signal-human/15 decoration-signal-human",
  uncertain: "decoration-signal-uncertain/50",
};
const dirClass: Record<Direction, string> = {
  ai: "text-signal-ai",
  human: "text-signal-human",
  neutral: "text-signal-uncertain",
};

function ReportPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fetchScan = useServerFn(getScan);
  const del = useServerFn(deleteScan);
  const { data, isLoading, error } = useQuery({
    queryKey: ["scans", id],
    queryFn: () => fetchScan({ data: { id, guestToken: getGuestToken() } }),
  });

  if (isLoading)
    return (
      <main className="mx-auto max-w-5xl px-6 py-14 text-muted-foreground">Loading report…</main>
    );
  if (error || !data)
    return (
      <main className="mx-auto max-w-5xl px-6 py-14">
        <p className="text-muted-foreground">Report not found, or it belongs to another session.</p>
        <Button asChild className="mt-4">
          <Link to="/history">Back to history</Link>
        </Button>
      </main>
    );

  const r = data.result as unknown as AnalysisResult;

  async function remove() {
    try {
      await del({ data: { id, guestToken: getGuestToken() } });
    } catch {
      toast.error("Could not delete");
      return;
    }
    qc.invalidateQueries({ queryKey: ["scans"] });
    navigate({ to: "/history" });
  }

  function download() {
    const md = buildMarkdownReport({ ...data!, result: r });
    const url = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `origin-report-${id.slice(0, 8)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="mx-auto max-w-6xl px-6 py-14">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="label-mono">
          Report · {new Date(data.created_at).toLocaleString()} · {data.model}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={download}>
            Download report
          </Button>
          <Button variant="outline" size="sm" onClick={remove}>
            Delete
          </Button>
          <Button asChild size="sm">
            <Link to="/analyze" search={{ mode: "text" }}>
              New analysis
            </Link>
          </Button>
        </div>
      </div>

      <section className="mt-6 grid gap-px overflow-hidden rounded-lg border border-border bg-border md:grid-cols-[1.2fr_1fr]">
        <div className="bg-card p-8">
          <p className="label-mono">Assessment</p>
          <h1 className="mt-3 font-display text-5xl md:text-6xl">{VERDICT_LABEL[r.verdict]}</h1>
          <p className="mt-5 text-muted-foreground">{r.summary}</p>
        </div>
        <div className="flex flex-col justify-between gap-6 bg-card p-8">
          <div>
            <p className="label-mono">AI-likelihood estimate</p>
            <p className="mt-2 font-mono text-6xl text-primary">
              {r.ai_likelihood}
              <span className="text-2xl text-muted-foreground">/100</span>
            </p>
            <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-primary" style={{ width: `${r.ai_likelihood}%` }} />
            </div>
          </div>
          <div className="flex justify-between label-mono">
            <span>
              Confidence: <span className="text-foreground">{r.confidence}</span>
            </span>
            <span>Model estimate · not calibrated</span>
          </div>
        </div>
      </section>

      <section className="mt-10 grid gap-10 md:grid-cols-[1.5fr_1fr]">
        <div>
          <div className="flex items-center justify-between">
            <p className="label-mono">Passage map</p>
            <div className="flex gap-4 label-mono">
              <span className="text-signal-ai">■ AI-like</span>
              <span className="text-signal-human">■ Human-like</span>
              <span>■ Uncertain</span>
            </div>
          </div>
          <div className="mt-4 rounded-lg border border-border bg-card p-6 leading-relaxed">
            {r.segments.map((s, i) => (
              <span
                key={i}
                title={s.reason}
                className={cn(
                  "cursor-help rounded-sm underline decoration-2 underline-offset-4",
                  segClass[s.assessment],
                )}
              >
                {s.text}{" "}
              </span>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Hover a passage to see the reasoning.
          </p>
        </div>

        <div className="space-y-10">
          <div>
            <p className="label-mono">Signals observed</p>
            <ul className="mt-4 space-y-4">
              {r.signals.map((s, i) => (
                <li key={i} className="border-l-2 border-border pl-4">
                  <p className="text-sm font-medium">
                    <span className={cn("mr-2 font-mono text-xs uppercase", dirClass[s.direction])}>
                      {s.direction}
                    </span>
                    {s.name}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">{s.explanation}</p>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="label-mono">Limitations</p>
            <ul className="mt-4 space-y-2 text-sm text-muted-foreground">
              {r.limitations.map((l, i) => (
                <li key={i}>— {l}</li>
              ))}
              <li>— The absence of AI indicators is not proof of human authorship.</li>
            </ul>
          </div>
        </div>
      </section>
    </main>
  );
}
