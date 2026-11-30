import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {
  ANOMALY_Z_THRESHOLD,
  analyzeDecodedPixels,
  classifyImageModality,
  computeEdgeMetrics,
  computeFlatBlockRatio,
  computeLaplacianMetrics,
  computeShannonEntropy,
  detectLocalAnomalies,
  evaluateMetricApplicability,
  extractChannelAndLuminanceStats,
} from "@/lib/image-metrics";
import { inspectAndNormalizeImage } from "@/lib/image-normalization";
import { aggregateEvidenceSignals, parseImageAnalysisJson } from "@/lib/image-analysis.validation";
import {
  buildImageMarkdownVerificationReport,
  buildImageVerificationReportData,
} from "@/lib/image-verification-report";
import { validateFilePrefix } from "@/lib/file-validation";
import {
  calculateAspectRatio,
  calculateMegapixels,
  type ImageFileProperties,
} from "@/lib/image-analysis";

function createSolidRgbBuffer(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
): Uint8Array {
  const buf = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i += 1) {
    buf[i * 3] = r;
    buf[i * 3 + 1] = g;
    buf[i * 3 + 2] = b;
  }
  return buf;
}

describe("Image Metrics & Forensic Measurement Engine", () => {
  describe("Mathematical correctness of pixel metrics", () => {
    it("computes exact Shannon entropy (0 bits for uniform, 1 bit for 50/50 binary, 8 bits for flat 256-bin)", () => {
      const uniformHist = new Uint32Array(256);
      uniformHist[128] = 1000;
      expect(computeShannonEntropy(uniformHist, 1000)).toBe(0);

      const binaryHist = new Uint32Array(256);
      binaryHist[0] = 500;
      binaryHist[255] = 500;
      expect(computeShannonEntropy(binaryHist, 1000)).toBe(1);

      const maxHist = new Uint32Array(256).fill(10);
      expect(computeShannonEntropy(maxHist, 2560)).toBe(8);
      expect(computeShannonEntropy(new Uint32Array(256), 0)).toBe(0);
    });

    it("computes accurate per-channel mean, population stdev, dynamic range, and clipping ratios", () => {
      const width = 4;
      const height = 4;
      const pixels = new Uint8Array(width * height * 3);
      for (let i = 0; i < width * height; i += 1) {
        const isEven = i % 2 === 0;
        pixels[i * 3] = isEven ? 0 : 200; // mean=100, stdev=100
        pixels[i * 3 + 1] = isEven ? 50 : 150; // mean=100, stdev=50
        pixels[i * 3 + 2] = 255; // mean=255, stdev=0, clipped white=1.0
      }

      const stats = extractChannelAndLuminanceStats(pixels, width, height, 3);
      expect(stats.r.mean).toBe(100);
      expect(stats.r.stdev).toBe(100);
      expect(stats.r.entropy).toBe(1);
      expect(stats.r.clippedBlackRatio).toBe(0.5);

      expect(stats.g.mean).toBe(100);
      expect(stats.g.stdev).toBe(50);

      expect(stats.b.mean).toBe(255);
      expect(stats.b.stdev).toBe(0);
      expect(stats.b.entropy).toBe(0);
      expect(stats.b.clippedWhiteRatio).toBe(1);
    });

