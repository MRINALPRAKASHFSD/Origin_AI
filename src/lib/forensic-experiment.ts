import fs from "node:fs";
import {
  applyDeterministicTransform,
  resolveSafeSamplePath,
  validateBenchmarkManifest,
  verifySampleBytesIntegrity,
  type BenchmarkDatasetManifest,
  type BenchmarkDatasetSample,
  type GroundTruthClass,
  type ImageTransformation,
} from "./benchmark-dataset";
import {
  calculateStratifiedBenchmarkReport,
  evaluateFeatureDiscrimination,
  type BenchmarkItem,
  type ExtractedNumericFeatureSample,
  type FeatureAuditReport,
  type ImageDetectionVerdict,
  type StratifiedBenchmarkReport,
} from "./image-benchmark";
import { RemoteGpuComputeBackend, type ComputeBackendId } from "./forensic-compute";
import { METRIC_ENGINE_VERSION } from "./image-metrics";
import { inspectAndNormalizeImage, type NormalizedImageOutput } from "./image-normalization";

export const AUDIT_FEATURE_NAMES = [
  "rMean",
  "gMean",
  "bMean",
  "rStdev",
  "gStdev",
  "bStdev",
  "luminanceEntropy",
  "laplacianVariance",
  "edgeDensity",
  "axisAlignedEdgeRatio",
  "flatBlockRatio",
  "quantizedColorCount",
  "anomalyCount",
  "highFreqEnergyRatio",
  "spectralRollOff",
  "azimuthalPeakRatio",
  "residualVariance",
  "residualKurtosis",
  "hasExif",
] as const;

export interface SampleExperimentRecord {
  sampleId: string;
  baseSampleId: string;
  filename: string;
  groundTruthLabel: GroundTruthClass;
  labelVerified: boolean;
  generationMethod: string;
  format: string;
  transformation: ImageTransformation;
  split: "dev" | "validation" | "holdout";
  predictedVerdict: ImageDetectionVerdict;
  aiLikelihood: number;
  confidence: "low" | "medium" | "high";
  detectedModality: string;
  sha256: string;
  sha256Matched: boolean;
  failedDecode: boolean;
  failureReason?: string | undefined;
  computeBackend: ComputeBackendId;
  durationMs: number;
  features: Record<string, number | null>;
}

export interface ExperimentRunConfig {
  evaluationMode: "pixel_baseline" | "live_vlm";
  includeTransforms: ImageTransformation[];
  useRemoteGpuIfConfigured: boolean;
  abstentionBand: [number, number];
}

