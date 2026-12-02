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

