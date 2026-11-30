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

