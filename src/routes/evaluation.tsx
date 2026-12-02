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

