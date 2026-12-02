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

