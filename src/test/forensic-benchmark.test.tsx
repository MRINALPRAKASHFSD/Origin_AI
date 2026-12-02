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

function makeCheckerboard(width: number, height: number, cellSize = 2): Float64Array {
  const out = new Float64Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const bit = (Math.floor(x / cellSize) + Math.floor(y / cellSize)) % 2;
      out[y * width + x] = bit === 0 ? 235 : 20;
    }
  }
  return out;
}

function makeSmoothGradient(width: number, height: number): Float64Array {
  const out = new Float64Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      out[y * width + x] = ((x + y) / Math.max(1, width + height - 2)) * 255;
    }
  }
  return out;
}

describe("Forensic Benchmark, Signal Processing & Calibration Suite", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe("2D-FFT Spectral & SRM Noise Residual Computation", () => {
    it("measures periodic checkerboard high-frequency energy cleanly vs smooth gradient", () => {
      const checker = computeFrequencySpectrum2dCpu(makeCheckerboard(64, 64, 2), 64, 64);
      const smooth = computeFrequencySpectrum2dCpu(makeSmoothGradient(64, 64), 64, 64);

      expect(checker.status).toBe("measured");
      expect(smooth.status).toBe("measured");
      expect(checker.highFreqEnergyRatio!).toBeGreaterThan(smooth.highFreqEnergyRatio!);
      expect(checker.spectralRollOff!).toBeGreaterThan(smooth.spectralRollOff!);
      expect(checker.azimuthalPeakRatio!).toBeGreaterThan(0);
      expect(checker.radialBandEnergies).toHaveLength(8);
    });

    it("returns insufficient_data for patches smaller than 64px in FFT or 8px in SRM residual", () => {
      const tiny = makeSmoothGradient(32, 32);
      const fft = computeFrequencySpectrum2dCpu(tiny, 32, 32);
      expect(fft.status).toBe("insufficient_data");
      expect(fft.highFreqEnergyRatio).toBeNull();

      const micro = makeSmoothGradient(4, 4);
      const srm = computeNoiseResidualCpu(micro, 4, 4);
      expect(srm.status).toBe("insufficient_data");
      expect(srm.residualVariance).toBeNull();
    });

    it("computes deterministic SRM 3x3 high-pass residual variance and kurtosis", () => {
      const a = computeNoiseResidualCpu(makeCheckerboard(64, 64, 2), 64, 64);
      const b = computeNoiseResidualCpu(makeCheckerboard(64, 64, 2), 64, 64);
      const smooth = computeNoiseResidualCpu(makeSmoothGradient(64, 64), 64, 64);

      expect(a.status).toBe("measured");
      expect(a).toEqual(b);
      expect(a.residualVariance!).toBeGreaterThan(smooth.residualVariance!);
      expect(a.residualKurtosis).not.toBeNull();
    });
  });

  describe("Modular Remote GPU Compute Backend & CPU Fallback", () => {
    it("falls back deterministically to CPU backend when unconfigured", async () => {
      const backend = new RemoteGpuComputeBackend({});
      expect(backend.isConfigured()).toBe(false);
      expect(backend.getCapabilities().cnnArtifactDetector).toBe(false);

      const lum = makeSmoothGradient(64, 64);
      const res = await backend.runInferenceWithFallback({
        imageBytes: new Uint8Array([1, 2, 3]),
        luminance: lum,
        width: 64,
        height: 64,
      });

      expect(res.usedBackend).toBe("cpu-ts-v1");
      expect(res.frequencySpectrum.status).toBe("measured");
      expect(res.noiseResidual.status).toBe("measured");
      expect(res.cnnArtifactScore).toBeNull();
      expect(res.fallbackReason).toContain("unconfigured");
    });

    it("falls back cleanly to CPU without throwing when remote GPU endpoint is unreachable", async () => {
      vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("ECONNREFUSED"));
      const backend = new RemoteGpuComputeBackend({
        endpointUrl: "http://127.0.0.1:9999",
        timeoutMs: 200,
      });
      expect(backend.isConfigured()).toBe(true);

      const lum = makeCheckerboard(64, 64, 2);
      const res = await backend.runInferenceWithFallback({
        imageBytes: new Uint8Array([1, 2, 3]),
        luminance: lum,
        width: 64,
        height: 64,
      });

      expect(res.usedBackend).toBe("cpu-ts-v1");
      expect(res.frequencySpectrum.status).toBe("measured");
      expect(res.fallbackReason).toContain("ECONNREFUSED");
    });
  });

  describe("Benchmark Dataset Schema, Provenance & Transform Robustness", () => {
    const validBaseSample = {
      sampleId: "s-1",
      relativePath: "test/fixtures/images/ai/event_poster.png",
      source: "internal-test",
      provenance: "Verified AI-generated test poster fixture",
      license: "Internal",
      groundTruthLabel: "ai" as const,
      labelVerified: true,
      generationMethod: "diffusion_poster",
      expectedModality: "mixed_media" as const,
      format: "PNG" as const,
      width: 1672,
      height: 941,
      transformations: ["none" as const],
      split: "holdout" as const,
      corruptExpected: false,
    };

    const validManifest: BenchmarkDatasetManifest = {
      datasetId: "test-ds",
      datasetVersion: "1.0.0",
      description: "Unit test dataset manifest",
      license: "Internal",
      createdAt: "2026-12-01T00:00:00Z",
      limitations: ["Small test manifest"],
      samples: [validBaseSample],
    };

    it("validates a well-formed manifest and blocks unknown+labelVerified, duplicates, and traversal", () => {
      expect(() => validateBenchmarkManifest(validManifest)).not.toThrow();

      // Rejects unknown with labelVerified=true
      expect(() =>
        validateBenchmarkManifest({
          ...validManifest,
          samples: [{ ...validBaseSample, groundTruthLabel: "unknown", labelVerified: true }],
        }),
      ).toThrow(/unknown/i);

      // Rejects duplicate sampleIds
      expect(() =>
        validateBenchmarkManifest({
          ...validManifest,
          samples: [validBaseSample, { ...validBaseSample }],
        }),
      ).toThrow(/Duplicate sampleId/i);

      // Rejects path traversal
      expect(() =>
        validateBenchmarkManifest({
          ...validManifest,
          samples: [{ ...validBaseSample, relativePath: "../../etc/passwd" }],
        }),
      ).toThrow();

      expect(() => resolveSafeSamplePath("/tmp/workspace", "../outside.png")).toThrow();
    });

    it("verifies SHA-256 sample integrity and fails closed on byte mismatch", () => {
      const bytes = Uint8Array.from([10, 20, 30, 40]);
      const actualHash = crypto.createHash("sha256").update(bytes).digest("hex");

      const ok = verifySampleBytesIntegrity({ ...validBaseSample, sha256: actualHash }, bytes);
      expect(ok.sha256Matched).toBe(true);

      const mismatch = verifySampleBytesIntegrity(
        { ...validBaseSample, sha256: "0".repeat(64) },
        bytes,
      );
      expect(mismatch.sha256Matched).toBe(false);
    });

    it("applies deterministic JPEG compression and resize transforms with Sharp", async () => {
      const { default: sharp } = await import("sharp");
      const pngBytes = await sharp({
        create: { width: 120, height: 80, channels: 3, background: { r: 100, g: 120, b: 140 } },
      })
        .png()
        .toBuffer();

      const jpeg = await applyDeterministicTransform(pngBytes, "jpeg_q75");
      expect(jpeg.format).toBe("JPEG");
      const jpegMeta = await sharp(jpeg.bytes).metadata();
      expect(jpegMeta.width).toBe(120);
      expect(jpegMeta.height).toBe(80);

      const resized = await applyDeterministicTransform(pngBytes, "resize_50pct");
      const resizedMeta = await sharp(resized.bytes).metadata();
      expect(resizedMeta.width).toBe(60);
      expect(resizedMeta.height).toBe(40);
    });
  });

  describe("Evaluation Metrics, ROC/PR Curves, Calibration & Feature Collinearity", () => {
    it("computes ROC-AUC, PR-AUC, FPR, FNR, and stratified slices accurately", () => {
      const items: BenchmarkItem[] = [
        {
          id: "ai-1",
          filename: "a1.png",
          groundTruth: "ai",
          predictedVerdict: "likely_ai_generated",
          aiLikelihood: 92,
          confidence: "high",
          format: "PNG",
          transformation: "none",
          modality: "digital_illustration",
          split: "holdout",
        },
        {
          id: "ai-2",
          filename: "a2.jpg",
          groundTruth: "ai",
          predictedVerdict: "likely_human_created",
          aiLikelihood: 35,
          confidence: "medium",
          format: "JPEG",
          transformation: "jpeg_q50",
          modality: "photograph",
          split: "holdout",
        },
        {
          id: "hu-1",
          filename: "h1.jpg",
          groundTruth: "human",
          predictedVerdict: "likely_human_created",
          aiLikelihood: 14,
          confidence: "high",
          format: "JPEG",
          transformation: "none",
          modality: "photograph",
          split: "holdout",
        },
        {
          id: "hu-2",
          filename: "h2.png",
          groundTruth: "human",
          predictedVerdict: "likely_ai_generated",
          aiLikelihood: 78,
          confidence: "medium",
          format: "PNG",
          transformation: "none",
          modality: "photograph",
          split: "holdout",
        },
      ];

      const metrics = calculateBenchmarkMetrics(items);
      expect(metrics.decisiveEvaluated).toBe(4);
      expect(metrics.accuracy).toBe(0.5);
      expect(metrics.falsePositiveRate).toBe(0.5);
      expect(metrics.falseNegativeRate).toBe(0.5);

      const curves = computeRocAndPrCurves(items);
      expect(curves.rocAuc).toBeGreaterThan(0.5);
      expect(curves.prAuc).toBeGreaterThan(0.5);
      expect(curves.rocCurve.length).toBeGreaterThan(2);

      const report = calculateStratifiedBenchmarkReport(items);
      expect(report.byFormat.map((s) => s.sliceKey).sort()).toEqual(["JPEG", "PNG"]);
      expect(report.byTransformation.map((s) => s.sliceKey).sort()).toEqual(["jpeg_q50", "none"]);
      expect(report.failureCases.some((f) => f.category === "false_positive")).toBe(true);
      expect(report.failureCases.some((f) => f.category === "false_negative")).toBe(true);
    });

    it("refuses probability calibration on small datasets and enables it when >=50 samples & >=20 per class", () => {
      const tinyItems: BenchmarkItem[] = [
        {
          id: "1",
          filename: "1.png",
          groundTruth: "ai",
          predictedVerdict: "likely_ai_generated",
          aiLikelihood: 85,
          confidence: "high",
        },
        {
          id: "2",
          filename: "2.png",
          groundTruth: "human",
          predictedVerdict: "likely_human_created",
          aiLikelihood: 15,
          confidence: "high",
        },
      ];
      const tinyCal = evaluateCalibration(tinyItems);
      expect(tinyCal.calibrationSupported).toBe(false);
      expect(tinyCal.recommendedMethod).toBe("none_insufficient_data");

      const largeItems: BenchmarkItem[] = [];
      for (let i = 0; i < Math.max(25, CALIBRATION_MIN_PER_CLASS); i += 1) {
        largeItems.push({
          id: `ai-${i}`,
          filename: `ai-${i}.png`,
          groundTruth: "ai",
          predictedVerdict: "likely_ai_generated",
          aiLikelihood: 88,
          confidence: "high",
        });
        largeItems.push({
          id: `hu-${i}`,
          filename: `hu-${i}.jpg`,
          groundTruth: "human",
          predictedVerdict: "likely_human_created",
          aiLikelihood: 12,
          confidence: "high",
        });
      }
      expect(largeItems.length).toBeGreaterThanOrEqual(CALIBRATION_MIN_DECISIVE_SAMPLES);
      const fullCal = evaluateCalibration(largeItems);
      expect(fullCal.calibrationSupported).toBe(true);
      expect(fullCal.brierScore).toBeLessThan(0.05);
      expect(fullCal.bins.some((b) => b.count > 0)).toBe(true);
    });

    it("flags collinear feature pairs exceeding |r| >= 0.85", () => {
      const samples = [
        { sampleId: "a1", groundTruth: "ai" as const, features: { rStdev: 10, gStdev: 10.1 } },
        { sampleId: "a2", groundTruth: "ai" as const, features: { rStdev: 20, gStdev: 20.2 } },
        { sampleId: "h1", groundTruth: "human" as const, features: { rStdev: 45, gStdev: 45.1 } },
        { sampleId: "h2", groundTruth: "human" as const, features: { rStdev: 60, gStdev: 59.9 } },
      ];

      const audit = evaluateFeatureDiscrimination(samples, ["rStdev", "gStdev"], 0.85);
      expect(audit.redundantPairCount).toBe(1);
      expect(audit.correlatedPairs[0]?.featureA).toBe("rStdev");
      expect(audit.correlatedPairs[0]?.featureB).toBe("gStdev");
      expect(audit.correlatedPairs[0]?.pearsonR).toBeGreaterThan(0.99);
      expect(audit.warnings.some((w) => w.includes("highly correlated feature pair"))).toBe(true);
    });
  });

  describe("Reproducible Experiment Runner & Comparison", () => {
    it("runs deterministic baseline experiment on repo manifest and catches corrupt decode failure", async () => {
      const manifestPath = path.resolve(process.cwd(), "test/fixtures/benchmark-manifest.json");
      const artifact = await runForensicExperiment({
        manifestPath,
        workspaceRoot: process.cwd(),
        experimentId: "test-repro-run",
      });

      expect(artifact.experimentId).toBe("test-repro-run");
      expect(artifact.datasetId).toBe("origin-ai-repo-micro-corpus");
      expect(artifact.datasetSummary.totalEvaluated).toBe(4);
      expect(artifact.datasetSummary.corruptOrErroredCount).toBe(1);
      expect(artifact.stratifiedReport.calibration.calibrationSupported).toBe(false);

      const corrupt = artifact.sampleResults.find(
        (s) => s.sampleId === "repo-corrupt-camera-photo",
      );
      expect(corrupt?.failedDecode).toBe(true);
      expect(corrupt?.sha256Matched).toBe(true);

      // Compare against synthetic candidate where verdicts improved
      const candidate: ExperimentRunArtifact = structuredClone(artifact);
      candidate.experimentId = "test-candidate";
      candidate.modelVersion = "candidate-v1";
      candidate.sampleResults[0] = {
        ...candidate.sampleResults[0]!,
        predictedVerdict: "likely_ai_generated",
        aiLikelihood: 89,
      };
      const diff = compareExperiments(artifact, candidate);
      expect(diff.datasetMatch).toBe(true);
      expect(diff.verdictChanges.length).toBe(1);
    });
  });

  describe("Research Evaluation Dashboard (/evaluation)", () => {
    it("renders experimental banner, dataset size, calibration status, and switches slice tabs", async () => {
      const { EvaluationDashboardPage } = await import("@/routes/evaluation");
      render(<EvaluationDashboardPage />);

      expect(
        screen.getByText(/EXPERIMENTAL RESEARCH BENCHMARK — NOT PRODUCTION ACCURACY/i),
      ).toBeInTheDocument();
      expect(screen.getByText("Dataset Size")).toBeInTheDocument();
      expect(screen.getByText("Unsupported")).toBeInTheDocument();
      expect(screen.getByText(/Calibration Readiness:/i)).toBeInTheDocument();

      // Switch slice tab to By Format
      const byFormatBtn = screen.getByRole("button", { name: "By Format" });
      fireEvent.click(byFormatBtn);
      expect(screen.getByText("PNG")).toBeInTheDocument();
      expect(screen.getByText("JPEG")).toBeInTheDocument();
    });
  });
});
