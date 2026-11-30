import type {
  AnomalyDetectionReport,
  ContentModalityAssessment,
  DetectedAnomalyRecord,
  EvidenceTaxonomy,
  ImageContentModality,
  ImageFileProperties,
  MetricApplicabilityEntry,
  MetricApplicabilityStatus,
  MetricProvenanceRecord,
  ScoreSemantics,
} from "./image-analysis";

import {
  defaultCpuComputeBackend,
  type FrequencySpectrum2dResult,
  type NoiseResidualResult,
} from "./forensic-compute";

export const METRIC_ENGINE_VERSION = "3.0.0";
export const ANOMALY_Z_THRESHOLD = 3.5;

export interface PixelAnalysisInput {
  /** Decoded sRGB raw raster buffer (3 channels RGB or 4 channels RGBA) */
  pixels: Uint8Array;
  width: number;
  height: number;
  channels: 3 | 4;
  /** Original image dimensions before analysis grid resizing */
  originalWidth: number;
  originalHeight: number;
  hasExif: boolean;
  /** Whether original image declared an alpha plane */
  declaredAlpha: boolean;
  /** Preprocessing description for provenance */
  preprocessing: string;
}

export interface ChannelHistogramResult {
  mean: number;
  stdev: number;
  entropy: number;
  min: number;
  max: number;
  clippedBlackRatio: number;
  clippedWhiteRatio: number;
}

export interface ComputedPixelMetrics {
  r: ChannelHistogramResult;
  g: ChannelHistogramResult;
  b: ChannelHistogramResult;
  luminanceEntropy: number;
  dynamicRange: number;
  clippedBlackRatio: number;
  clippedWhiteRatio: number;
  hasMeaningfulTransparency: boolean;
  transparentPixelRatio: number;
  laplacianVariance: number | null;
  laplacianStdDev: number | null;
  laplacianMeanAbsEnergy: number | null;
  edgeDensity: number | null;
  axisAlignedEdgeRatio: number | null;
  flatBlockRatio: number;
  quantizedColorCount: number;
  highLuminanceRatio: number;
  nearBinaryRatio: number;
  modality: ContentModalityAssessment;
  applicability: Record<string, MetricApplicabilityEntry>;
  anomalyDetection: AnomalyDetectionReport;
  spectralMetrics: FrequencySpectrum2dResult;
  noiseResidualMetrics: NoiseResidualResult;
  provenanceRecords: MetricProvenanceRecord[];
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Exact Shannon entropy H = -sum(p_i * log2(p_i)) over 256 intensity bins.
 * Returns a deterministic value in [0, 8] bits per pixel.
 */
export function computeShannonEntropy(histogram: ArrayLike<number>, totalCount: number): number {
  if (totalCount <= 0) return 0;
  let entropy = 0;
  for (let i = 0; i < histogram.length; i += 1) {
    const count = histogram[i] ?? 0;
    if (count <= 0) continue;
    const p = count / totalCount;
    entropy -= p * Math.log2(p);
  }
  return roundTo(Math.max(0, Math.min(8, entropy)), 4);
}

