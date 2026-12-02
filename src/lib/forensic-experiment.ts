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

export interface ExperimentRunArtifact {
  experimentId: string;
  executedAt: string;
  datasetId: string;
  datasetVersion: string;
  modelVersion: string;
  metricEngineVersion: string;
  computeBackendId: ComputeBackendId;
  experimentalWarning: string;
  config: ExperimentRunConfig;
  datasetSummary: {
    totalEvaluated: number;
    baseSampleCount: number;
    corruptOrErroredCount: number;
    classDistribution: Record<GroundTruthClass, number>;
    limitations: string[];
  };
  stratifiedReport: StratifiedBenchmarkReport;
  featureAudit: FeatureAuditReport;
  sampleResults: SampleExperimentRecord[];
}

export interface ExperimentComparisonResult {
  baselineId: string;
  candidateId: string;
  baselineModelVersion: string;
  candidateModelVersion: string;
  datasetMatch: boolean;
  deltas: {
    accuracyDelta: number | null;
    f1Delta: number | null;
    rocAucDelta: number | null;
    prAucDelta: number | null;
    fprDelta: number | null;
    fnrDelta: number | null;
    abstentionRateDelta: number;
  };
  verdictChanges: Array<{
    sampleId: string;
    groundTruth: GroundTruthClass;
    baselineVerdict: ImageDetectionVerdict;
    candidateVerdict: ImageDetectionVerdict;
    baselineScore: number;
    candidateScore: number;
  }>;
  summary: string;
}

/**
 * Extracts flat numeric feature map from normalized pixel/structural metrics
 * for correlation auditing and transformation stability checks.
 */
export function extractNumericFeatures(norm: NormalizedImageOutput): Record<string, number | null> {
  const sm = norm.structuralMetrics;
  return {
    rMean: sm.channelStats?.r.mean ?? null,
    gMean: sm.channelStats?.g.mean ?? null,
    bMean: sm.channelStats?.b.mean ?? null,
    rStdev: sm.channelStats?.r.stdev ?? null,
    gStdev: sm.channelStats?.g.stdev ?? null,
    bStdev: sm.channelStats?.b.stdev ?? null,
    luminanceEntropy: sm.luminanceEntropy ?? null,
    laplacianVariance: sm.laplacianVariance ?? null,
    edgeDensity: sm.edgeDensity ?? null,
    axisAlignedEdgeRatio: sm.axisAlignedEdgeRatio ?? null,
    flatBlockRatio: sm.flatBlockRatio ?? null,
    quantizedColorCount: sm.quantizedColorCount ?? null,
    anomalyCount:
      norm.anomalyDetection?.status === "completed" ? norm.anomalyDetection.anomalyCount : null,
    highFreqEnergyRatio: sm.spectralMetrics?.highFreqEnergyRatio ?? null,
    spectralRollOff: sm.spectralMetrics?.spectralRollOff ?? null,
    azimuthalPeakRatio: sm.spectralMetrics?.azimuthalPeakRatio ?? null,
    residualVariance: sm.noiseResidualMetrics?.residualVariance ?? null,
    residualKurtosis: sm.noiseResidualMetrics?.residualKurtosis ?? null,
    hasExif: norm.originalProperties.hasExif ? 1 : 0,
  };
}

/**
 * Conservative pixel-only baseline evaluation without multimodal VLM inference.
 * Refuses to invent decisive authorship claims from isolated scalar statistics alone:
 * scores stay strictly near neutral 50 (`inconclusive`) because pixel statistics alone
 * are not a trained AI classifier; empirical VLM + future CNN/ViT models override this.
 */
function scorePixelBaselineConservatively(norm: NormalizedImageOutput): {
  predictedVerdict: ImageDetectionVerdict;
  aiLikelihood: number;
  confidence: "low" | "medium" | "high";
} {
  const spectral = norm.structuralMetrics.spectralMetrics;
  const anomalies = norm.anomalyDetection;

  // Bounded exploratory heuristic offset without pretending decisive classifier status
  let offset = 0;
  if (
    norm.structuralMetrics.frequencyDomainStatus === "measured" &&
    spectral &&
    (spectral.azimuthalPeakRatio ?? 0) >= 3.0
  ) {
    offset += 8;
  }
  if (
    anomalies?.status === "completed" &&
    anomalies.anomalyCount >= 2 &&
    norm.contentModality?.detectedClass === "photograph"
  ) {
    offset += 6;
  }

  const aiLikelihood = Math.max(5, Math.min(95, 50 + offset));
  return {
    predictedVerdict: "inconclusive",
    aiLikelihood,
    confidence: "low",
  };
}

async function evaluateSingleEntry(params: {
  sample: BenchmarkDatasetSample;
  transformation: ImageTransformation;
  bytes: Uint8Array;
  mimeType: string;
  format: string;
  sha256: string;
  sha256Matched: boolean;
  gpuAdapter: RemoteGpuComputeBackend;
  useRemoteGpu: boolean;
}): Promise<SampleExperimentRecord> {
  const t0 = performance.now();
  const { sample, transformation, bytes, mimeType, format, sha256, sha256Matched } = params;
  const variantId =
    transformation === "none" ? sample.sampleId : `${sample.sampleId}__${transformation}`;
  const variantFilename =
    transformation === "none"
      ? (sample.relativePath.split("/").pop() ?? sample.sampleId)
      : `${sample.sampleId}_${transformation}.${format.toLowerCase()}`;

  try {
    const norm = await inspectAndNormalizeImage({
      imageBytes: bytes,
      claimedMimeType: mimeType,
      filename: variantFilename,
    });
    const features = extractNumericFeatures(norm);
    const baseline = scorePixelBaselineConservatively(norm);
    const backend: ComputeBackendId =
      params.useRemoteGpu && params.gpuAdapter.isConfigured()
        ? "remote-nvidia-cuda-v1"
        : "cpu-ts-v1";

    return {
      sampleId: variantId,
      baseSampleId: sample.sampleId,
      filename: variantFilename,
      groundTruthLabel: sample.groundTruthLabel,
      labelVerified: sample.labelVerified,
      generationMethod: sample.generationMethod,
      format,
      transformation,
      split: sample.split,
      predictedVerdict: baseline.predictedVerdict,
      aiLikelihood: baseline.aiLikelihood,
      confidence: baseline.confidence,
      detectedModality: norm.contentModality?.detectedClass ?? "unknown",
      sha256,
      sha256Matched,
      failedDecode: false,
      computeBackend: backend,
      durationMs: Math.round(performance.now() - t0),
      features,
    };
  } catch (err) {
    return {
      sampleId: variantId,
      baseSampleId: sample.sampleId,
      filename: variantFilename,
      groundTruthLabel: sample.groundTruthLabel,
      labelVerified: sample.labelVerified,
      generationMethod: sample.generationMethod,
      format,
      transformation,
      split: sample.split,
      predictedVerdict: "inconclusive",
      aiLikelihood: 50,
      confidence: "low",
      detectedModality: "unknown",
      sha256,
      sha256Matched,
      failedDecode: true,
      failureReason: err instanceof Error ? err.message : "Image decode failed",
      computeBackend: "cpu-ts-v1",
      durationMs: Math.round(performance.now() - t0),
      features: Object.fromEntries(AUDIT_FEATURE_NAMES.map((f) => [f, null])),
    };
  }
}

/**
 * Runs a reproducible forensic benchmark experiment against a validated manifest on disk.
 */
export async function runForensicExperiment(options: {
  manifestPath: string;
  workspaceRoot?: string | undefined;
  includeTransforms?: ImageTransformation[] | undefined;
  useRemoteGpuIfConfigured?: boolean | undefined;
  modelVersion?: string | undefined;
  experimentId?: string | undefined;
}): Promise<ExperimentRunArtifact> {
  const workspaceRoot = options.workspaceRoot ?? process.cwd();
  const rawJson = JSON.parse(fs.readFileSync(options.manifestPath, "utf8")) as unknown;
  const manifest: BenchmarkDatasetManifest = validateBenchmarkManifest(rawJson);

  const transforms: ImageTransformation[] =
    options.includeTransforms && options.includeTransforms.length > 0
      ? options.includeTransforms
      : ["none"];

  const gpuAdapter = new RemoteGpuComputeBackend();
  const sampleResults: SampleExperimentRecord[] = [];

  for (const sample of manifest.samples) {
    const absPath = resolveSafeSamplePath(workspaceRoot, sample.relativePath);
    const bytes = new Uint8Array(fs.readFileSync(absPath));
    const integrity = verifySampleBytesIntegrity(sample, bytes);

    if (!integrity.valid) {
      sampleResults.push({
        sampleId: sample.sampleId,
        baseSampleId: sample.sampleId,
        filename: sample.relativePath.split("/").pop() ?? sample.sampleId,
        groundTruthLabel: sample.groundTruthLabel,
        labelVerified: sample.labelVerified,
        generationMethod: sample.generationMethod,
        format: sample.format,
        transformation: "none",
        split: sample.split,
        predictedVerdict: "inconclusive",
        aiLikelihood: 50,
        confidence: "low",
        detectedModality: "unknown",
        sha256: integrity.actualSha256,
        sha256Matched: integrity.sha256Matched,
        failedDecode: true,
        failureReason: integrity.reason ?? "Asset checksum or byte integrity check failed.",
        computeBackend: "cpu-ts-v1",
        durationMs: 0,
        features: Object.fromEntries(AUDIT_FEATURE_NAMES.map((f) => [f, null])),
      });
      continue;
    }

    const baseMime =
      sample.format === "PNG"
        ? "image/png"
        : sample.format === "WEBP"
          ? "image/webp"
          : "image/jpeg";

    // Always evaluate original (`none`)
    const baseRecord = await evaluateSingleEntry({
      sample,
      transformation: "none",
      bytes,
      mimeType: baseMime,
      format: sample.format,
      sha256: integrity.actualSha256,
      sha256Matched: integrity.sha256Matched,
      gpuAdapter,
      useRemoteGpu: Boolean(options.useRemoteGpuIfConfigured),
    });
    sampleResults.push(baseRecord);

    // Optional deterministic transformation stress-tests on decodable verified assets
    if (!baseRecord.failedDecode && !sample.corruptExpected) {
      for (const tf of transforms) {
        if (tf === "none") continue;
        try {
          const transformed = await applyDeterministicTransform(bytes, tf);
          const rec = await evaluateSingleEntry({
            sample,
            transformation: tf,
            bytes: transformed.bytes,
            mimeType: transformed.mimeType,
            format: transformed.format,
            sha256: integrity.actualSha256,
            sha256Matched: true,
            gpuAdapter,
            useRemoteGpu: Boolean(options.useRemoteGpuIfConfigured),
          });
          sampleResults.push(rec);
        } catch (err) {
          sampleResults.push({
            sampleId: `${sample.sampleId}__${tf}`,
            baseSampleId: sample.sampleId,
            filename: `${sample.sampleId}_${tf}`,
            groundTruthLabel: sample.groundTruthLabel,
            labelVerified: sample.labelVerified,
            generationMethod: sample.generationMethod,
            format: sample.format,
            transformation: tf,
            split: sample.split,
            predictedVerdict: "inconclusive",
            aiLikelihood: 50,
            confidence: "low",
            detectedModality: "unknown",
            sha256: integrity.actualSha256,
            sha256Matched: true,
            failedDecode: true,
            failureReason: err instanceof Error ? err.message : "Transform failed",
            computeBackend: "cpu-ts-v1",
            durationMs: 0,
            features: Object.fromEntries(AUDIT_FEATURE_NAMES.map((f) => [f, null])),
          });
        }
      }
    }
  }

  const benchmarkItems: BenchmarkItem[] = sampleResults.map((r) => ({
    id: r.sampleId,
    filename: r.filename,
    groundTruth: r.groundTruthLabel,
    predictedVerdict: r.predictedVerdict,
    aiLikelihood: r.aiLikelihood,
    confidence: r.confidence,
    format: r.format,
    transformation: r.transformation,
    modality: r.detectedModality,
    split: r.split,
    failedDecode: r.failedDecode,
    failureReason: r.failureReason,
  }));

  const stratifiedReport = calculateStratifiedBenchmarkReport(benchmarkItems);

  const featureSamples: ExtractedNumericFeatureSample[] = sampleResults
    .filter((r) => !r.failedDecode)
    .map((r) => ({
      sampleId: r.sampleId,
      groundTruth: r.groundTruthLabel,
      features: r.features,
    }));

  const featureAudit = evaluateFeatureDiscrimination(featureSamples, [...AUDIT_FEATURE_NAMES]);

  const uniqueBinaryBaseIds = new Set(
    sampleResults
      .filter(
        (r) => !r.failedDecode && (r.groundTruthLabel === "ai" || r.groundTruthLabel === "human"),
      )
      .map((r) => r.baseSampleId),
  );
  if (uniqueBinaryBaseIds.size < 10) {
    featureAudit.warnings.unshift(
      `Only ${uniqueBinaryBaseIds.size} distinct base AI/Human source image(s) evaluated (${sampleResults.length} total rows including transforms). Single-feature AUC and Fisher separation on pseudo-replicated transforms cannot establish generalizable feature importance.`,
    );
  }

  const executedAt = new Date().toISOString();
  const experimentId =
    options.experimentId ??
    `exp-${manifest.datasetId}-${executedAt.replace(/[:.]/g, "-").slice(0, 19)}`;

  const modelVersion = options.modelVersion ?? `pixel-heuristic-baseline-v${METRIC_ENGINE_VERSION}`;

  const limitations = [
    ...manifest.limitations,
    "Offline pixel baseline evaluates deterministic structural/spectral/noise features only; scalar pixel statistics alone abstain ('inconclusive') rather than claiming decisive AI authorship.",
    ...(stratifiedReport.calibration.calibrationSupported
      ? []
      : [stratifiedReport.calibration.reason]),
  ];

  return {
    experimentId,
    executedAt,
    datasetId: manifest.datasetId,
    datasetVersion: manifest.datasetVersion,
    modelVersion,
    metricEngineVersion: METRIC_ENGINE_VERSION,
    computeBackendId:
      options.useRemoteGpuIfConfigured && gpuAdapter.isConfigured()
        ? "remote-nvidia-cuda-v1"
        : "cpu-ts-v1",
    experimentalWarning:
      "EXPERIMENTAL RESEARCH BENCHMARK — Do NOT represent these offline corpus metrics as production classification accuracy.",
    config: {
      evaluationMode: "pixel_baseline",
      includeTransforms: transforms,
      useRemoteGpuIfConfigured: Boolean(options.useRemoteGpuIfConfigured),
      abstentionBand: [40, 60],
    },
    datasetSummary: {
      totalEvaluated: sampleResults.length,
      baseSampleCount: manifest.samples.length,
      corruptOrErroredCount: sampleResults.filter((r) => r.failedDecode).length,
      classDistribution: stratifiedReport.classDistribution,
      limitations,
    },
    stratifiedReport,
    featureAudit,
    sampleResults,
  };
}

function deltaOrNull(a: number | null, b: number | null): number | null {
  if (a === null || b === null) return null;
  return Math.round((b - a) * 10000) / 10000;
}

/**
 * Compares two reproducible experiment runs (`baseline` vs `candidate`)
 * across primary accuracy/ROC/FPR/FNR metrics and per-sample verdict shifts.
 */
export function compareExperiments(
  baseline: ExperimentRunArtifact,
  candidate: ExperimentRunArtifact,
): ExperimentComparisonResult {
  const bMap = new Map(baseline.sampleResults.map((s) => [s.sampleId, s]));
  const verdictChanges: ExperimentComparisonResult["verdictChanges"] = [];

  for (const candSample of candidate.sampleResults) {
    const baseSample = bMap.get(candSample.sampleId);
    if (!baseSample) continue;
    if (
      baseSample.predictedVerdict !== candSample.predictedVerdict ||
      baseSample.aiLikelihood !== candSample.aiLikelihood
    ) {
      verdictChanges.push({
        sampleId: candSample.sampleId,
        groundTruth: candSample.groundTruthLabel,
        baselineVerdict: baseSample.predictedVerdict,
        candidateVerdict: candSample.predictedVerdict,
        baselineScore: baseSample.aiLikelihood,
        candidateScore: candSample.aiLikelihood,
      });
    }
  }

  const bm = baseline.stratifiedReport.overall;
  const cm = candidate.stratifiedReport.overall;
  const bc = baseline.stratifiedReport.curves;
  const cc = candidate.stratifiedReport.curves;

  const deltas = {
    accuracyDelta: deltaOrNull(bm.accuracy, cm.accuracy),
    f1Delta: deltaOrNull(bm.f1Score, cm.f1Score),
    rocAucDelta: deltaOrNull(bc.rocAuc, cc.rocAuc),
    prAucDelta: deltaOrNull(bc.prAuc, cc.prAuc),
    fprDelta: deltaOrNull(bm.falsePositiveRate, cm.falsePositiveRate),
    fnrDelta: deltaOrNull(bm.falseNegativeRate, cm.falseNegativeRate),
    abstentionRateDelta: Math.round((cm.abstentionRate - bm.abstentionRate) * 10000) / 10000,
  };

  return {
    baselineId: baseline.experimentId,
    candidateId: candidate.experimentId,
    baselineModelVersion: baseline.modelVersion,
    candidateModelVersion: candidate.modelVersion,
    datasetMatch:
      baseline.datasetId === candidate.datasetId &&
      baseline.datasetVersion === candidate.datasetVersion,
    deltas,
    verdictChanges,
    summary: `Compared ${baseline.modelVersion} -> ${candidate.modelVersion} on ${candidate.datasetId}@${candidate.datasetVersion}: ${verdictChanges.length} sample prediction change(s), accuracy delta=${deltas.accuracyDelta ?? "N/A"}, ROC-AUC delta=${deltas.rocAucDelta ?? "N/A"}.`,
  };
}
