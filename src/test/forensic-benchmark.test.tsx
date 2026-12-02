import crypto from "node:crypto";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  applyDeterministicTransform,
  resolveSafeSamplePath,
  validateBenchmarkManifest,
  verifySampleBytesIntegrity,
  type BenchmarkDatasetManifest,
} from "@/lib/benchmark-dataset";
import {
  computeFrequencySpectrum2dCpu,
  computeNoiseResidualCpu,
  RemoteGpuComputeBackend,
} from "@/lib/forensic-compute";
import {
  compareExperiments,
  runForensicExperiment,
  type ExperimentRunArtifact,
} from "@/lib/forensic-experiment";
import {
  CALIBRATION_MIN_DECISIVE_SAMPLES,
  CALIBRATION_MIN_PER_CLASS,
  calculateBenchmarkMetrics,
  calculateStratifiedBenchmarkReport,
  computeRocAndPrCurves,
  evaluateCalibration,
  evaluateFeatureDiscrimination,
  type BenchmarkItem,
} from "@/lib/image-benchmark";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  Link: ({ children, ...props }: { children: React.ReactNode; to?: string }) => (
    <a href={props.to ?? "#"} {...props}>
      {children}
    </a>
  ),
}));

