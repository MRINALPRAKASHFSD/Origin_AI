import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { listScans } from "@/lib/scans.functions";
import { getGuestToken } from "@/lib/guest";
import { VERDICT_LABEL, type Verdict } from "@/lib/analysis";
import { BRAND } from "@/lib/brand";

export const Route = createFileRoute("/history")({
  ssr: false,
  head: () => ({
    meta: [
      { title: `Scan history — ${BRAND.name}` },
      { name: "description", content: "Your recent AI-origin analyses." },
      { property: "og:title", content: `Scan history — ${BRAND.name}` },
      { property: "og:description", content: "Your recent AI-origin analyses." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: HistoryPage,
});

function HistoryPage() {
  const list = useServerFn(listScans);
  const { data, isLoading, error } = useQuery({
    queryKey: ["scans"],
    queryFn: () => list({ data: { guestToken: getGuestToken() } }),
  });

  return (
    <main className="mx-auto max-w-5xl px-6 py-14">
      <div className="flex items-end justify-between">
        <div>
          <p className="label-mono">Archive</p>
          <h1 className="mt-3 font-display text-5xl">Case files</h1>
        </div>
        <Button asChild>
          <Link to="/analyze" search={{ mode: "text" }}>
            New analysis
          </Link>
        </Button>
      </div>
      {data?.mode === "guest" && (
        <p className="mt-6 rounded-md border border-border bg-card p-4 text-sm text-muted-foreground">
          You're browsing as a guest. These scans are tied to this browser and may be lost if you
          clear site data or switch devices.{" "}
          <Link to="/auth" className="text-primary underline">
            Create an account
          </Link>{" "}
          to keep future scans across devices (existing guest scans are not moved automatically).
        </p>
      )}
      <div className="mt-8 divide-y divide-border rounded-lg border border-border">
        {isLoading && <p className="p-6 text-sm text-muted-foreground">Loading…</p>}
        {error && <p className="p-6 text-sm text-destructive">Could not load history.</p>}
        {data?.rows.length === 0 && (
          <p className="p-6 text-sm text-muted-foreground">No scans yet.</p>
        )}
        {data?.rows.map((s) => (
          <Link
            key={s.id}
            to="/scans/$id"
            params={{ id: s.id }}
            className="flex items-center gap-6 p-5 transition-colors hover:bg-accent"
          >
            <span className="w-12 font-mono text-2xl text-primary">{s.ai_likelihood ?? "–"}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate">{s.title}</p>
              <p className="mt-1 label-mono">
                {VERDICT_LABEL[s.verdict as Verdict]} · {s.confidence} confidence ·{" "}
                {new Date(s.created_at).toLocaleString()}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </main>
  );
}
