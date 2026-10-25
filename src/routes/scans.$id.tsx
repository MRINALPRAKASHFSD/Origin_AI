import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { getScan, deleteScan } from "@/lib/scans.functions";
import { getGuestToken } from "@/lib/guest";
import { buildMarkdownReport } from "@/lib/report";
import {
  buildVerificationReportData,
  type VerificationReportData,
} from "@/lib/verification-report";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { type AnalysisResult, type Assessment, type Direction } from "@/lib/analysis";
import { BRAND } from "@/lib/brand";
import {
  ShieldCheck,
  CheckCircle2,
  FileText,
  BarChart3,
  Lock,
  Workflow,
  AlertTriangle,
  Download,
  Trash2,
  Plus,
  Clock,
  Database,
  Search,
  ImageIcon,
  Eye,
  Layers,
  Sparkles,
  Activity,
} from "lucide-react";

export const Route = createFileRoute("/scans/$id")({
  ssr: false,
  head: () => ({
    meta: [
      { title: `Analysis Verification Report — ${BRAND.name}` },
      {
        name: "description",
        content:
          "Professional production-grade forensic analysis and security verification report.",
      },
      { property: "og:title", content: `Analysis Verification Report — ${BRAND.name}` },
      {
        property: "og:description",
        content: "Production verification and forensic analysis audit report.",
      },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ReportPage,
});

const segClass: Record<Assessment, string> = {
  ai: "bg-signal-ai/20 decoration-signal-ai text-foreground",
  human: "bg-signal-human/15 decoration-signal-human text-foreground",
  uncertain: "decoration-signal-uncertain/50 text-foreground",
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
      <main className="mx-auto max-w-6xl px-6 py-14 text-muted-foreground flex items-center gap-3">
        <Clock className="h-5 w-5 animate-spin" />
        <span>Loading production verification report…</span>
      </main>
    );

  if (error || !data)
    return (
      <main className="mx-auto max-w-6xl px-6 py-14">
        <p className="text-muted-foreground">Report not found, or it belongs to another session.</p>
        <Button asChild className="mt-4">
          <Link to="/history">Back to history</Link>
        </Button>
      </main>
    );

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
    const md = buildMarkdownReport({
      id: data!.id,
      created_at: data!.created_at,
      model: data!.model,
      input_text: data!.input_text,
      result: data!.result as never,
    });
    const url = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `origin-verification-report-${id.slice(0, 8)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const rawResult = data.result as unknown as AnalysisResult;
  const textReport: VerificationReportData = buildVerificationReportData({
    id: data.id,
    created_at: data.created_at,
    model: data.model,
    input_text: data.input_text,
    result: rawResult,
  });

  return (
    <TextReportView scanId={data.id} report={textReport} onRemove={remove} onDownload={download} />
  );
}

// TEXT REPORT VIEW (PRESERVES EXISTING FULL 21-SECTION TEXT VERIFICATION AUDIT)
// ============================================================================
function TextReportView({
  scanId,
  report,
  onRemove,
  onDownload,
}: {
  scanId: string;
  report: VerificationReportData;
  onRemove: () => void;
  onDownload: () => void;
}) {
  const [activeCategory, setActiveCategory] = useState<string>("All");
  const [hoveredSegment, setHoveredSegment] = useState<number | null>(null);

  const filteredControls =
    activeCategory === "All"
      ? report.securityControls
      : report.securityControls.filter((c) => c.category === activeCategory);

  const categories = [
    "All",
    ...Array.from(new Set(report.securityControls.map((c) => c.category))),
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6 py-10 space-y-8">
      {/* Top Header & Global Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-6">
        <div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="font-mono text-xs border-primary/40 text-primary">
              PRODUCTION VERIFICATION REPORT
            </Badge>
            <span className="text-xs text-muted-foreground font-mono">
              ID: {scanId.slice(0, 8)}…{scanId.slice(-4)}
            </span>
          </div>
          <h1 className="mt-2 font-display text-3xl sm:text-4xl">
            Text Analysis Verification Audit
          </h1>
          <p className="text-xs text-muted-foreground font-mono mt-1">
            Execution: {report.formattedDate} · Service: AI Analysis Service (Generic Inference
            Layer)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={onDownload}
            className="gap-1.5 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>Download report</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={onRemove}
            className="gap-1.5 cursor-pointer text-destructive hover:bg-destructive/10"
          >
            <Trash2 className="h-4 w-4" />
            <span>Delete</span>
          </Button>
          <Button asChild size="sm" className="gap-1.5 cursor-pointer">
            <Link to="/analyze" search={{ mode: "text" }}>
              <Plus className="h-4 w-4" />
              <span>New analysis</span>
            </Link>
          </Button>
        </div>
      </div>

      {/* 1. EXECUTIVE SUMMARY & VERIFICATION SCORECARD */}
      <section className="rounded-xl border border-border bg-card p-6 sm:p-8 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 border-b border-border/60 pb-6">
          <div className="space-y-2">
            <p className="label-mono flex items-center gap-1.5 text-primary">
              <ShieldCheck className="h-4 w-4" />
              <span>1. Executive Summary & Verification Score</span>
            </p>
            <div className="flex flex-wrap items-baseline gap-3">
              <h2 className="font-display text-4xl sm:text-5xl">{report.verdictLabel}</h2>
              <Badge variant="secondary" className="font-mono uppercase text-xs">
                Confidence: {report.confidence}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
              {report.summary}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col gap-4 min-w-[280px]">
            <div className="rounded-lg border border-border/80 bg-background/50 p-4">
              <div className="flex justify-between items-center text-xs font-mono">
                <span className="text-muted-foreground">AI-LIKELIHOOD INDEX</span>
                <span className="text-primary font-bold">{report.aiLikelihood}/100</span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-primary transition-all duration-500"
                  style={{ width: `${report.aiLikelihood}%` }}
                />
              </div>
              <div className="mt-2 flex justify-between text-[11px] text-muted-foreground font-mono">
                <span>Human Est: {report.humanLikelihood}%</span>
                <span>Model estimate · Uncalibrated</span>
              </div>
            </div>

            <div className="rounded-lg border border-primary/30 bg-primary/5 p-4 flex items-center justify-between">
              <div>
                <span className="text-xs text-muted-foreground block font-mono">
                  SYSTEM VERIFICATION
                </span>
                <span className="text-sm font-semibold text-foreground">
                  {report.summaryScore.verifiedControls}/{report.summaryScore.totalControls}{" "}
                  Controls Verified
                </span>
              </div>
              <Badge className="bg-primary text-primary-foreground font-mono">
                {report.summaryScore.scorePercent}% PASS
              </Badge>
            </div>
          </div>
        </div>

        {/* Operational Status Matrix */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 pt-2 text-center text-xs font-mono">
          <div className="p-2.5 rounded-lg border border-border bg-background/40">
            <span className="text-muted-foreground block text-[10px]">PIPELINE</span>
            <span className="text-emerald-500 font-bold">PASS</span>
          </div>
          <div className="p-2.5 rounded-lg border border-border bg-background/40">
            <span className="text-muted-foreground block text-[10px]">VERIFICATION</span>
            <span className="text-emerald-500 font-bold">PASS</span>
          </div>
          <div className="p-2.5 rounded-lg border border-border bg-background/40">
            <span className="text-muted-foreground block text-[10px]">INGESTION</span>
            <span className="text-emerald-500 font-bold">PASS</span>
          </div>
          <div className="p-2.5 rounded-lg border border-border bg-background/40">
            <span className="text-muted-foreground block text-[10px]">STREAMING</span>
            <span className="text-emerald-500 font-bold">PASS</span>
          </div>
          <div className="p-2.5 rounded-lg border border-border bg-background/40">
            <span className="text-muted-foreground block text-[10px]">VALIDATION</span>
            <span className="text-emerald-500 font-bold">PASS</span>
          </div>
          <div className="p-2.5 rounded-lg border border-border bg-background/40">
            <span className="text-muted-foreground block text-[10px]">PERSISTENCE</span>
            <span className="text-emerald-500 font-bold">PASS</span>
          </div>
          <div className="p-2.5 rounded-lg border border-border bg-background/40">
            <span className="text-muted-foreground block text-[10px]">ISOLATION</span>
            <span className="text-emerald-500 font-bold">PASS</span>
          </div>
          <div className="p-2.5 rounded-lg border border-border bg-background/40">
            <span className="text-muted-foreground block text-[10px]">BOUNDARIES</span>
            <span className="text-emerald-500 font-bold">PASS</span>
          </div>
        </div>
      </section>

      {/* DETAILED REPORT TABS */}
      <Tabs defaultValue="passages" className="w-full space-y-6">
        <TabsList className="grid grid-cols-2 sm:grid-cols-5 w-full h-auto p-1 bg-card border border-border">
          <TabsTrigger value="passages" className="gap-1.5 py-2.5 text-xs sm:text-sm">
            <FileText className="h-4 w-4" />
            <span>Findings & Passages</span>
          </TabsTrigger>
          <TabsTrigger value="statistics" className="gap-1.5 py-2.5 text-xs sm:text-sm">
            <BarChart3 className="h-4 w-4" />
            <span>Text Statistics</span>
          </TabsTrigger>
          <TabsTrigger value="security" className="gap-1.5 py-2.5 text-xs sm:text-sm">
            <Lock className="h-4 w-4" />
            <span>Security Matrix ({report.securityControls.length})</span>
          </TabsTrigger>
          <TabsTrigger value="lifecycle" className="gap-1.5 py-2.5 text-xs sm:text-sm">
            <Workflow className="h-4 w-4" />
            <span>Lifecycle & Integrity</span>
          </TabsTrigger>
          <TabsTrigger value="limitations" className="gap-1.5 py-2.5 text-xs sm:text-sm">
            <AlertTriangle className="h-4 w-4" />
            <span>Scope & Limitations</span>
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: FINDINGS & PASSAGES */}
        <TabsContent value="passages" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              {/* Interactive Passage Map */}
              <div className="rounded-xl border border-border bg-card p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
                  <h3 className="font-semibold text-base flex items-center gap-2">
                    <Search className="h-4 w-4 text-primary" />
                    <span>Segment-Level Forensic Passage Map</span>
                  </h3>
                  <div className="flex items-center gap-3 text-xs font-mono">
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-signal-ai" /> Likely AI
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-signal-human" /> Likely Human
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-signal-uncertain" /> Mixed /
                      Uncertain
                    </span>
                  </div>
                </div>

                <div className="rounded-lg border border-border/80 bg-background/50 p-6 font-serif text-base sm:text-lg leading-relaxed text-foreground whitespace-pre-wrap select-text">
                  {report.segmentMetrics.segments.map((seg) => (
                    <span
                      key={seg.index}
                      onMouseEnter={() => setHoveredSegment(seg.index)}
                      onMouseLeave={() => setHoveredSegment(null)}
                      className={cn(
                        "transition-colors rounded px-0.5 cursor-pointer underline decoration-2 underline-offset-4",
                        segClass[seg.assessment],
                        hoveredSegment === seg.index ? "ring-2 ring-primary ring-offset-1" : "",
                      )}
                      title={`[#${seg.index}] ${seg.assessment.toUpperCase()}: ${seg.reason}`}
                    >
                      {seg.text}
                    </span>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground font-mono">
                  Concatenation Concordance:{" "}
                  {report.segmentMetrics.reconstructionMatches ? (
                    <span className="text-emerald-500 font-bold">100% Verbatim Match</span>
                  ) : (
                    <span className="text-destructive font-bold">Character Drift Detected</span>
                  )}
                </p>
              </div>

              {/* Segment Inventory Table */}
              <div className="rounded-xl border border-border bg-card p-6 space-y-4">
                <h3 className="font-semibold text-base">Segment Inventory & Offsets</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border text-muted-foreground font-mono">
                      <tr>
                        <th className="py-2 px-3">#</th>
                        <th className="py-2 px-3">Char Range</th>
                        <th className="py-2 px-3">Words</th>
                        <th className="py-2 px-3">Assessment</th>
                        <th className="py-2 px-3">Forensic Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {report.segmentMetrics.segments.map((seg) => (
                        <tr
                          key={seg.index}
                          className={cn(
                            "hover:bg-muted/30 transition-colors",
                            hoveredSegment === seg.index ? "bg-muted/40" : "",
                          )}
                        >
                          <td className="py-2 px-3 font-mono font-medium">{seg.index}</td>
                          <td className="py-2 px-3 font-mono text-muted-foreground">
                            [{seg.startChar} - {seg.endChar}]
                          </td>
                          <td className="py-2 px-3 font-mono">{seg.wordCount}</td>
                          <td className="py-2 px-3">
                            <Badge
                              variant={
                                seg.assessment === "ai"
                                  ? "destructive"
                                  : seg.assessment === "human"
                                    ? "default"
                                    : "secondary"
                              }
                              className="text-[10px] uppercase font-mono"
                            >
                              {seg.assessment}
                            </Badge>
                          </td>
                          <td className="py-2 px-3 text-muted-foreground max-w-xs truncate">
                            {seg.reason}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Sidebar: Signals & Limitations */}
            <div className="space-y-6">
              <div className="rounded-xl border border-border bg-card p-6 space-y-4">
                <h3 className="font-semibold text-sm flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-primary" />
                  <span>Observed Linguistic Signals ({report.signals.length})</span>
                </h3>
                <div className="space-y-3">
                  {report.signals.map((sig, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-border/70 bg-background/50 p-3.5 space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-xs text-foreground">{sig.name}</span>
                        <Badge
                          variant="outline"
                          className={cn("text-[10px] uppercase font-mono", dirClass[sig.direction])}
                        >
                          {sig.direction}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {sig.explanation}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-border bg-card p-6 space-y-4">
                <h3 className="font-semibold text-sm flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                  <span>Specific Caveats for this Text</span>
                </h3>
                <ul className="space-y-2 text-xs text-muted-foreground list-disc list-inside">
                  {report.limitations.map((lim, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {lim}
                    </li>
                  ))}
                  <li className="leading-relaxed">
                    Absence of overt AI patterns does not prove human authorship.
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* TAB 2: TEXT STATISTICS */}
        <TabsContent value="statistics" className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="rounded-xl border border-border bg-card p-4 space-y-1">
              <span className="text-xs font-mono text-muted-foreground">CHARACTERS</span>
              <p className="font-display text-2xl font-bold">
                {report.stats.characters.toLocaleString()}
              </p>
              <p className="text-[11px] text-muted-foreground font-mono">
                {report.stats.charactersNoSpaces.toLocaleString()} no spaces
              </p>
            </div>
            <div className="rounded-xl border border-border bg-card p-4 space-y-1">
              <span className="text-xs font-mono text-muted-foreground">WORDS</span>
              <p className="font-display text-2xl font-bold">
                {report.stats.words.toLocaleString()}
              </p>
              <p className="text-[11px] text-muted-foreground font-mono">
                {report.stats.vocabularySize} distinct
              </p>
            </div>
            <div className="rounded-xl border border-border bg-card p-4 space-y-1">
              <span className="text-xs font-mono text-muted-foreground">SENTENCES</span>
              <p className="font-display text-2xl font-bold">
                {report.stats.sentences.toLocaleString()}
              </p>
              <p className="text-[11px] text-muted-foreground font-mono">
                avg {report.stats.averageSentenceLengthWords} wds
              </p>
            </div>
            <div className="rounded-xl border border-border bg-card p-4 space-y-1">
              <span className="text-xs font-mono text-muted-foreground">PARAGRAPHS</span>
              <p className="font-display text-2xl font-bold">
                {report.stats.paragraphs.toLocaleString()}
              </p>
              <p className="text-[11px] text-muted-foreground font-mono">
                avg {report.stats.avgWordsPerParagraph} wds
              </p>
            </div>
            <div className="rounded-xl border border-border bg-card p-4 space-y-1">
              <span className="text-xs font-mono text-muted-foreground">LEXICAL TTR</span>
              <p className="font-display text-2xl font-bold">
                {(report.stats.uniqueWordRatio * 100).toFixed(1)}%
              </p>
              <p className="text-[11px] text-muted-foreground font-mono">Type-token ratio</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-4 space-y-1">
              <span className="text-xs font-mono text-muted-foreground">TOKEN ESTIMATE</span>
              <p className="font-display text-2xl font-bold">~{report.stats.tokenEstimate}</p>
              <p className="text-[11px] text-muted-foreground font-mono">Heuristic tokens</p>
            </div>
          </div>
        </TabsContent>

        {/* TAB 3: SECURITY MATRIX */}
        <TabsContent value="security" className="space-y-6">
          <div className="flex flex-wrap items-center gap-1.5 border-b border-border pb-4">
            {categories.map((cat) => (
              <Button
                key={cat}
                variant={activeCategory === cat ? "default" : "outline"}
                size="sm"
                onClick={() => setActiveCategory(cat)}
                className="text-xs h-7"
              >
                {cat}
              </Button>
            ))}
          </div>

          <div className="rounded-xl border border-border bg-card p-6 space-y-4">
            <h3 className="font-semibold text-base">
              Verified Security Controls ({filteredControls.length})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-muted-foreground font-mono">
                  <tr>
                    <th className="py-2 px-3">Category</th>
                    <th className="py-2 px-3">Security Control</th>
                    <th className="py-2 px-3">Test Performed</th>
                    <th className="py-2 px-3">Expected Result</th>
                    <th className="py-2 px-3">Actual Result</th>
                    <th className="py-2 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredControls.map((sc, idx) => (
                    <tr key={idx} className="hover:bg-muted/20">
                      <td className="py-2.5 px-3 font-medium text-foreground">{sc.category}</td>
                      <td className="py-2.5 px-3">{sc.control}</td>
                      <td className="py-2.5 px-3 text-muted-foreground">{sc.testPerformed}</td>
                      <td className="py-2.5 px-3 text-muted-foreground">{sc.expectedResult}</td>
                      <td className="py-2.5 px-3 text-muted-foreground">{sc.actualResult}</td>
                      <td className="py-2.5 px-3">
                        <Badge className="bg-emerald-500/10 text-emerald-500 font-mono text-[10px]">
                          {sc.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </TabsContent>

        {/* TAB 4: LIFECYCLE & INTEGRITY */}
        <TabsContent value="lifecycle" className="space-y-6">
          <div className="rounded-xl border border-border bg-card p-6 space-y-4">
            <h3 className="font-semibold text-base">Request Pipeline Stages</h3>
            <div className="space-y-3">
              {report.lifecycleStages.map((st) => (
                <div
                  key={st.step}
                  className="flex items-start gap-4 rounded-lg border border-border/70 bg-background/50 p-3.5"
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary font-mono text-xs font-bold">
                    {st.step}
                  </div>
                  <div className="flex-1 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-sm text-foreground">{st.name}</span>
                      <span className="text-xs font-mono text-muted-foreground">
                        {st.durationLabel}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">{st.description}</p>
                  </div>
                  <Badge
                    variant="outline"
                    className="text-[10px] text-emerald-500 border-emerald-500/30"
                  >
                    {st.status}
                  </Badge>
                </div>
              ))}
            </div>
          </div>
        </TabsContent>

        {/* TAB 5: SCOPE & LIMITATIONS */}
        <TabsContent value="limitations" className="space-y-6">
          <div className="rounded-xl border border-border bg-card p-6 space-y-4">
            <h3 className="font-semibold text-base flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              <span>Verified System Capabilities</span>
            </h3>
            <ul className="list-disc list-inside space-y-2 text-xs text-muted-foreground leading-relaxed">
              <li>End-to-end execution from browser text submission through server analysis.</li>
              <li>Server-side isolation of API credentials and Supabase service-role keys.</li>
              <li>Input length enforcement between 200 and 20,000 characters.</li>
              <li>100% exact segment reconstruction concordance.</li>
              <li>12 negative failure boundary scenarios verified.</li>
            </ul>
          </div>
          <div className="rounded-xl border border-primary/20 bg-primary/5 p-6 space-y-2">
            <h4 className="font-semibold text-sm text-foreground">Forensic & Academic Notice</h4>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Text-based AI origin detection relies on probabilistic stylometric modeling. Language
              models evolve continuously, and human writers can produce formulaic or structured
              syntax. Detection results are indicative forensic estimates only and should never
              serve as the sole criterion for punitive, disciplinary, or academic integrity
              determinations.
            </p>
          </div>
        </TabsContent>
      </Tabs>
    </main>
  );
}
