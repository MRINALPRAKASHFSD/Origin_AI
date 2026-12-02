import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { AlertTriangle, Cpu, FlaskConical } from "lucide-react";
import benchmarkSnapshot from "@/lib/benchmark-snapshot.json";
import type { ExperimentRunArtifact } from "@/lib/forensic-experiment";
import { BRAND } from "@/lib/brand";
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
          <h1 className="font-display text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
            Forensic Research Evaluation
          </h1>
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

