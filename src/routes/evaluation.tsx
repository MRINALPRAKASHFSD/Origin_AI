import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { AlertTriangle, Cpu, FlaskConical } from "lucide-react";
import benchmarkSnapshot from "@/lib/benchmark-snapshot.json";
import type { ExperimentRunArtifact } from "@/lib/forensic-experiment";
import { BRAND } from "@/lib/brand";
import { OriginLogo } from "@/components/OriginLogo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/evaluation")({
  head: () => ({
    meta: [
      { title: `Research Evaluation & Benchmark — ${BRAND.name}` },
      {
        name: "description",
        content:
          "Internal offline forensic benchmark metrics, feature collinearity audit, calibration readiness, and hardware compute profile.",
      },
    ],
  }),
  component: EvaluationDashboardPage,
});

type SliceTab = "byTransformation" | "byFormat" | "byModality" | "byCategory";

function fmtPct(v: number | null | undefined): string {
  if (v === null || v === undefined) return "N/A";
  return `${(v * 100).toFixed(1)}%`;
}

function fmtNum(v: number | null | undefined, digits = 3): string {
  if (v === null || v === undefined) return "N/A";
  return v.toFixed(digits);
}

export function EvaluationDashboardPage() {
  const [sliceTab, setSliceTab] = useState<SliceTab>("byTransformation");
  const artifact = benchmarkSnapshot as unknown as ExperimentRunArtifact;
  const rep = artifact.stratifiedReport;
  const overall = rep.overall;
  const curves = rep.curves;
  const calibration = rep.calibration;
  const activeSlices = rep[sliceTab] ?? [];

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6 py-10 space-y-8">
      {/* Experimental Notice Banner */}
      <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 flex items-start gap-3">
        <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1 text-sm">
          <p className="font-semibold text-amber-200">
            EXPERIMENTAL RESEARCH BENCHMARK — NOT PRODUCTION ACCURACY
          </p>
          <p className="text-xs text-amber-100/80 leading-relaxed">
            {artifact.experimentalWarning} Live user scan reports retain{" "}
            <code className="font-mono">PENDING_LABELED_DATASET</code> until validated on an
            independent multi-source benchmark corpus (&ge; 50 decisive samples, &ge; 20 per class).
          </p>
        </div>
      </div>

      {/* Header */}
      <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-border pb-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <OriginLogo variant="icon" size="sm" to={false} eager />
            <h1 className="font-display text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
              Forensic Research Evaluation
            </h1>
          </div>
          <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
            Reproducible benchmark audit for Origin AI pixel, spectral (2D-FFT), SRM noise residual,
            feature correlation, and probability calibration readiness.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Badge variant="outline" className="font-mono text-xs">
            Dataset: {artifact.datasetId}@{artifact.datasetVersion}
          </Badge>
          <Badge variant="outline" className="font-mono text-xs">
            Model: {artifact.modelVersion}
          </Badge>
        </div>
      </header>

      {/* Run Metadata & Primary Metrics */}
      <section aria-label="Benchmark overview metrics" className="space-y-4">
        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border rounded-lg border border-border bg-card">
          <div className="p-5 space-y-1">
            <dt className="text-xs font-medium text-muted-foreground">Dataset Size</dt>
            <dd className="font-display text-3xl text-foreground tabular-nums">
              {artifact.datasetSummary.totalEvaluated}
            </dd>
            <p className="text-xs text-muted-foreground font-mono">
              {artifact.datasetSummary.baseSampleCount} base assets ·{" "}
              {artifact.datasetSummary.corruptOrErroredCount} decode failure(s)
            </p>
          </div>

          <div className="p-5 space-y-1">
            <dt className="text-xs font-medium text-muted-foreground">Accuracy &amp; F1-Score</dt>
            <dd className="font-display text-3xl text-foreground tabular-nums">
              {overall.accuracy !== null ? fmtPct(overall.accuracy) : "Abstained"}
            </dd>
            <p className="text-xs text-muted-foreground font-mono">
              F1: {fmtNum(overall.f1Score)} · Abstention: {fmtPct(overall.abstentionRate)}
            </p>
          </div>

          <div className="p-5 space-y-1">
            <dt className="text-xs font-medium text-muted-foreground">Error Rates &amp; ROC-AUC</dt>
            <dd className="font-display text-3xl text-foreground tabular-nums">
              {fmtNum(curves.rocAuc)}
            </dd>
            <p className="text-xs text-muted-foreground font-mono">
              FPR: {fmtPct(overall.falsePositiveRate)} · FNR: {fmtPct(overall.falseNegativeRate)} ·
              PR-AUC: {fmtNum(curves.prAuc)}
            </p>
          </div>

          <div className="p-5 space-y-1">
            <dt className="text-xs font-medium text-muted-foreground">Calibration &amp; Compute</dt>
            <dd className="font-display text-3xl text-foreground tabular-nums">
              {calibration.calibrationSupported ? "Ready" : "Unsupported"}
            </dd>
            <p className="text-xs text-muted-foreground font-mono">
              Backend: {artifact.computeBackendId} · {new Date(artifact.executedAt).toISOString()}
            </p>
          </div>
        </dl>

        {/* Class Distribution */}
        <div className="rounded-lg border border-border bg-card p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-foreground">Class Distribution</h2>
            <p className="text-xs text-muted-foreground">
              Experiment ID: <code className="font-mono">{artifact.experimentId}</code> · Metric
              Engine <code className="font-mono">v{artifact.metricEngineVersion}</code>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
            <Badge variant="outline">AI: {rep.classDistribution.ai}</Badge>
            <Badge variant="outline">Human: {rep.classDistribution.human}</Badge>
            <Badge variant="outline">Edited: {rep.classDistribution.edited}</Badge>
            <Badge variant="outline">Unknown/Corrupt: {rep.classDistribution.unknown}</Badge>
          </div>
        </div>
      </section>

      {/* Stratified Performance Breakdown */}
      <section className="rounded-lg border border-border bg-card p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-foreground">
              Stratified Benchmark Breakdown
            </h2>
            <p className="text-xs text-muted-foreground">
              Performance sliced independently across transformations, formats, modalities, and
              ground-truth classes.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["byTransformation", "By Transformation"],
                ["byFormat", "By Format"],
                ["byModality", "By Modality"],
                ["byCategory", "By Class"],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                type="button"
                size="sm"
                variant={sliceTab === key ? "default" : "outline"}
                onClick={() => setSliceTab(key)}
                className="text-xs cursor-pointer"
              >
                {label}
              </Button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="border-b border-border text-muted-foreground font-mono">
              <tr>
                <th className="py-2.5 px-3">Slice</th>
                <th className="py-2.5 px-3">Samples</th>
                <th className="py-2.5 px-3">Decisive</th>
                <th className="py-2.5 px-3">Accuracy</th>
                <th className="py-2.5 px-3">F1</th>
                <th className="py-2.5 px-3">Abstention</th>
                <th className="py-2.5 px-3">ROC-AUC</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {activeSlices.map((sl) => (
                <tr key={sl.sliceKey} className="hover:bg-accent/25">
                  <td className="py-3 px-3 font-mono font-medium text-foreground">{sl.sliceKey}</td>
                  <td className="py-3 px-3 font-mono tabular-nums">{sl.sampleCount}</td>
                  <td className="py-3 px-3 font-mono tabular-nums">
                    {sl.metrics.decisiveEvaluated}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums">
                    {fmtPct(sl.metrics.accuracy)}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums">{fmtNum(sl.metrics.f1Score)}</td>
                  <td className="py-3 px-3 font-mono tabular-nums">
                    {fmtPct(sl.metrics.abstentionRate)}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums">{fmtNum(sl.curves.rocAuc)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Feature Audit & Redundancy Warnings */}
      <section className="rounded-lg border border-border bg-card p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>Feature Discrimination &amp; Collinearity Audit</span>
          </h2>
          <p className="text-xs text-muted-foreground">
            Identifies empirical separation vs highly correlated feature pairs (|r| &ge; 0.85) to
            prevent double-counting in scoring.
          </p>
        </div>

        {artifact.featureAudit.warnings.length > 0 && (
          <ul className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3.5 space-y-1.5 text-xs text-amber-200/90 list-disc list-inside">
            {artifact.featureAudit.warnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        )}

        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-secondary border-b border-border text-muted-foreground font-mono">
              <tr>
                <th className="py-2.5 px-3">Feature</th>
                <th className="py-2.5 px-3">AI Mean</th>
                <th className="py-2.5 px-3">Human Mean</th>
                <th className="py-2.5 px-3">Fisher Ratio</th>
                <th className="py-2.5 px-3">Single-Feat AUC</th>
                <th className="py-2.5 px-3">Assessment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {artifact.featureAudit.evaluatedFeatures.map((feat) => (
                <tr key={feat.feature} className="hover:bg-accent/25">
                  <td className="py-2.5 px-3 font-mono text-primary">{feat.feature}</td>
                  <td className="py-2.5 px-3 font-mono tabular-nums">{fmtNum(feat.aiMean)}</td>
                  <td className="py-2.5 px-3 font-mono tabular-nums">{fmtNum(feat.humanMean)}</td>
                  <td className="py-2.5 px-3 font-mono tabular-nums">
                    {fmtNum(feat.fisherDiscriminantRatio)}
                  </td>
                  <td className="py-2.5 px-3 font-mono tabular-nums">
                    {fmtNum(feat.singleFeatureRocAuc)}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-muted-foreground">
                    {feat.utilityAssessment}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* GPU Compute Readiness & Known Limitations */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-border bg-card p-6 space-y-3">
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
            <Cpu className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>GPU Acceleration Architecture</span>
          </h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Active execution backend:{" "}
            <code className="font-mono text-foreground">{artifact.computeBackendId}</code>. 2D
            Radix-2 FFT spectral analysis and 3x3 SRM high-pass residual computation run natively on
            CPU without GPU dependencies. Future NVIDIA CUDA / Triton acceleration hooks into{" "}
            <code className="font-mono">RemoteGpuComputeBackend</code> when{" "}
            <code className="font-mono">FORENSIC_GPU_SERVICE_URL</code> is configured.
          </p>
          <p className="text-xs text-muted-foreground">
            Calibration Readiness: <span className="text-foreground">{calibration.reason}</span>
          </p>
        </div>

        <div className="rounded-lg border border-border bg-card p-6 space-y-3">
          <h2 className="text-base font-semibold text-foreground">
            Known Limitations &amp; Failure Cases ({rep.failureCases.length})
          </h2>
          <ul className="space-y-1.5 text-xs text-muted-foreground list-disc list-inside leading-relaxed">
            {artifact.datasetSummary.limitations.map((lim, idx) => (
              <li key={idx}>{lim}</li>
            ))}
          </ul>
        </div>
      </section>

      <div className="pt-2">
        <Button asChild variant="outline" size="sm">
          <Link to="/analyze" search={{ mode: "image" }}>
            Back to Image Analysis
          </Link>
        </Button>
      </div>
    </main>
  );
}
