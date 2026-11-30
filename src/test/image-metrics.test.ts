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

