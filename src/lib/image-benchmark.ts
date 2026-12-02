// Evaluation utility for Origin AI Image Detection
// Calculates empirical benchmark metrics, ROC/PR curves, stratified breakdowns,
// feature correlation audits, and sample-gated calibration readiness checks.

export type GroundTruthClass = "ai" | "human" | "edited" | "unknown";

export type ImageDetectionVerdict = "likely_ai_generated" | "likely_human_created" | "inconclusive";

export interface BenchmarkItem {
  id: string;
  filename: string;
  groundTruth: GroundTruthClass;
  predictedVerdict: ImageDetectionVerdict;
  aiLikelihood: number; // 0 - 100
  confidence: "low" | "medium" | "high";
  format?: "PNG" | "JPEG" | "WEBP" | string | undefined;
  transformation?: string | undefined;
  modality?: string | undefined;
  split?: "dev" | "validation" | "holdout" | undefined;
  failedDecode?: boolean | undefined;
  failureReason?: string | undefined;
}

export interface ConfusionMatrix {
  tp: number; // Ground truth AI correctly predicted AI
  fp: number; // Ground truth Human incorrectly predicted AI
  tn: number; // Ground truth Human correctly predicted Human
  fn: number; // Ground truth AI incorrectly predicted Human
  inconclusive: number; // Abstained / inconclusive predictions
  editedCount: number; // Mixed / edited items
}

export interface ClassScoreDistribution {
  count: number;
  meanScore: number;
  minScore: number;
  maxScore: number;
}

export interface BenchmarkMetrics {
  totalEvaluated: number;
  decisiveEvaluated: number;
  accuracy: number | null;
  precision: number | null;
  recall: number | null;
  f1Score: number | null;
  falsePositiveRate: number | null;
  falseNegativeRate: number | null;
  abstentionRate: number;
  averageConfidence: number; // 0 - 1
  confusionMatrix: ConfusionMatrix;
  scoreDistributionByClass: Record<GroundTruthClass, ClassScoreDistribution>;
  benchmarkStatus: "MEASURED" | "PENDING_LABELED_DATASET";
  statusSummary: string;
}

export interface RocCurvePoint {
  threshold: number;
  tpr: number;
  fpr: number;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
}

export interface PrCurvePoint {
  threshold: number;
  precision: number;
  recall: number;
}

export interface CurveEvaluationResult {
  positiveCount: number;
  negativeCount: number;
  rocAuc: number | null;
  prAuc: number | null;
  rocCurve: RocCurvePoint[];
  prCurve: PrCurvePoint[];
  note: string;
}

export interface CalibrationBin {
  binLabel: string;
  rangeMin: number;
  rangeMax: number;
  count: number;
  meanPredictedProb: number;
  empiricalAiRate: number;
}

export const CALIBRATION_MIN_DECISIVE_SAMPLES = 50;
export const CALIBRATION_MIN_PER_CLASS = 20;

export interface CalibrationAuditResult {
  calibrationSupported: boolean;
  sampleCount: number;
  positiveCount: number;
  negativeCount: number;
  brierScore: number | null;
  expectedCalibrationError: number | null;
  recommendedMethod: "platt_scaling" | "temperature_scaling" | "none_insufficient_data";
  bins: CalibrationBin[];
  reason: string;
}

export interface BenchmarkFailureCase {
  id: string;
  filename: string;
  groundTruth: GroundTruthClass;
  predictedVerdict: ImageDetectionVerdict;
  aiLikelihood: number;
  format?: string | undefined;
  transformation?: string | undefined;
  modality?: string | undefined;
  category: "false_positive" | "false_negative" | "abstention" | "decode_failure";
  detail: string;
}

export interface StratifiedSliceMetrics {
  sliceKey: string;
  sampleCount: number;
  classDistribution: Record<GroundTruthClass, number>;
  metrics: BenchmarkMetrics;
  curves: CurveEvaluationResult;
}

export interface StratifiedBenchmarkReport {
  overall: BenchmarkMetrics;
  curves: CurveEvaluationResult;
  calibration: CalibrationAuditResult;
  classDistribution: Record<GroundTruthClass, number>;
  byFormat: StratifiedSliceMetrics[];
  byTransformation: StratifiedSliceMetrics[];
  byModality: StratifiedSliceMetrics[];
  bySplit: StratifiedSliceMetrics[];
  byCategory: StratifiedSliceMetrics[];
  failureCases: BenchmarkFailureCase[];
}

export interface ExtractedNumericFeatureSample {
  sampleId: string;
  groundTruth: GroundTruthClass;
  features: Record<string, number | null | undefined>;
}

export interface FeatureEvaluationEntry {
  feature: string;
  validSampleCount: number;
  aiMean: number | null;
  aiStdDev: number | null;
  humanMean: number | null;
  humanStdDev: number | null;
  fisherDiscriminantRatio: number | null;
  singleFeatureRocAuc: number | null;
  utilityAssessment: "promising_signal" | "weak_or_redundant" | "insufficient_samples";
  limitations: string;
}

export interface FeatureCorrelationPair {
  featureA: string;
  featureB: string;
  pearsonR: number;
  redundant: boolean;
}

export interface FeatureAuditReport {
  evaluatedFeatures: FeatureEvaluationEntry[];
  correlatedPairs: FeatureCorrelationPair[];
  redundantPairCount: number;
  warnings: string[];
}

function roundTo(val: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(val * f) / f;
}

/**
 * Calculates empirical detection benchmark metrics.
 * Decisive metrics (accuracy, precision, recall, F1, FPR, FNR) evaluate samples where
 * ground truth is binary (`ai` vs `human`) and the detector did not abstain.
 * Samples with `groundTruth === "unknown"` or `"edited"` are tracked separately without
 * fabricating binary accuracy labels.
 */
export function calculateBenchmarkMetrics(items: BenchmarkItem[]): BenchmarkMetrics {
  const emptyDistribution = (): ClassScoreDistribution => ({
    count: 0,
    meanScore: 0,
    minScore: 0,
    maxScore: 0,
  });

  const dist: Record<GroundTruthClass, { count: number; sum: number; min: number; max: number }> = {
    ai: { count: 0, sum: 0, min: 100, max: 0 },
    human: { count: 0, sum: 0, min: 100, max: 0 },
    edited: { count: 0, sum: 0, min: 100, max: 0 },
    unknown: { count: 0, sum: 0, min: 100, max: 0 },
  };

  const matrix: ConfusionMatrix = {
    tp: 0,
    fp: 0,
    tn: 0,
    fn: 0,
    inconclusive: 0,
    editedCount: 0,
  };

  let confidenceSum = 0;

  for (const item of items) {
    const d = dist[item.groundTruth];
    if (d) {
      d.count += 1;
      d.sum += item.aiLikelihood;
      d.min = Math.min(d.min, item.aiLikelihood);
      d.max = Math.max(d.max, item.aiLikelihood);
    }

    const confWeight =
      item.confidence === "high" ? 1.0 : item.confidence === "medium" ? 0.65 : 0.35;
    confidenceSum += confWeight;

    if (item.predictedVerdict === "inconclusive" || item.failedDecode) {
      matrix.inconclusive += 1;
      continue;
    }

    if (item.groundTruth === "edited") {
      matrix.editedCount += 1;
      continue;
    }

    if (item.groundTruth === "ai") {
      if (item.predictedVerdict === "likely_ai_generated") {
        matrix.tp += 1;
      } else if (item.predictedVerdict === "likely_human_created") {
        matrix.fn += 1;
      }
    } else if (item.groundTruth === "human") {
      if (item.predictedVerdict === "likely_human_created") {
        matrix.tn += 1;
      } else if (item.predictedVerdict === "likely_ai_generated") {
        matrix.fp += 1;
      }
    }
  }

  const scoreDistributionByClass: Record<GroundTruthClass, ClassScoreDistribution> = {
    ai:
      dist.ai.count > 0
        ? {
            count: dist.ai.count,
            meanScore: Math.round((dist.ai.sum / dist.ai.count) * 10) / 10,
            minScore: dist.ai.min,
            maxScore: dist.ai.max,
          }
        : emptyDistribution(),
    human:
      dist.human.count > 0
        ? {
            count: dist.human.count,
            meanScore: Math.round((dist.human.sum / dist.human.count) * 10) / 10,
            minScore: dist.human.min,
            maxScore: dist.human.max,
          }
        : emptyDistribution(),
    edited:
      dist.edited.count > 0
        ? {
            count: dist.edited.count,
            meanScore: Math.round((dist.edited.sum / dist.edited.count) * 10) / 10,
            minScore: dist.edited.min,
            maxScore: dist.edited.max,
          }
        : emptyDistribution(),
    unknown:
      dist.unknown.count > 0
        ? {
            count: dist.unknown.count,
            meanScore: Math.round((dist.unknown.sum / dist.unknown.count) * 10) / 10,
            minScore: dist.unknown.min,
            maxScore: dist.unknown.max,
          }
        : emptyDistribution(),
  };

  const total = items.length;
  if (total === 0) {
    return {
      totalEvaluated: 0,
      decisiveEvaluated: 0,
      accuracy: null,
      precision: null,
      recall: null,
      f1Score: null,
      falsePositiveRate: null,
      falseNegativeRate: null,
      abstentionRate: 0,
      averageConfidence: 0,
      confusionMatrix: matrix,
      scoreDistributionByClass,
      benchmarkStatus: "PENDING_LABELED_DATASET",
      statusSummary: "Benchmark performance: Not measured — labeled evaluation dataset required.",
    };
  }

  const decisiveEvaluated = matrix.tp + matrix.fp + matrix.tn + matrix.fn;
  const accuracy =
    decisiveEvaluated > 0 ? roundTo((matrix.tp + matrix.tn) / decisiveEvaluated, 3) : null;

  const precision =
    matrix.tp + matrix.fp > 0 ? roundTo(matrix.tp / (matrix.tp + matrix.fp), 3) : null;

  const recall = matrix.tp + matrix.fn > 0 ? roundTo(matrix.tp / (matrix.tp + matrix.fn), 3) : null;

  const f1Score =
    precision !== null && recall !== null && precision + recall > 0
      ? roundTo((2 * precision * recall) / (precision + recall), 3)
      : null;

  const falsePositiveRate =
    matrix.fp + matrix.tn > 0 ? roundTo(matrix.fp / (matrix.fp + matrix.tn), 3) : null;

  const falseNegativeRate =
    matrix.tp + matrix.fn > 0 ? roundTo(matrix.fn / (matrix.tp + matrix.fn), 3) : null;

  const abstentionRate = roundTo(matrix.inconclusive / total, 3);
  const averageConfidence = roundTo(confidenceSum / total, 3);

  return {
    totalEvaluated: total,
    decisiveEvaluated,
    accuracy,
    precision,
    recall,
    f1Score,
    falsePositiveRate,
    falseNegativeRate,
    abstentionRate,
    averageConfidence,
    confusionMatrix: matrix,
    scoreDistributionByClass,
    benchmarkStatus: "MEASURED",
    statusSummary: `Measured across ${total} benchmark samples (${decisiveEvaluated} decisive, ${matrix.inconclusive} abstentions). Accuracy: ${accuracy !== null ? (accuracy * 100).toFixed(1) + "%" : "N/A"}, F1: ${f1Score ?? "N/A"}.`,
  };
}

/**
 * Computes ROC curve (TPR vs FPR) and Precision-Recall curve across distinct score thresholds
 * on verified binary (`ai` vs `human`) non-corrupt samples.
 */
export function computeRocAndPrCurves(items: BenchmarkItem[]): CurveEvaluationResult {
  const binary = items.filter(
    (i) => !i.failedDecode && (i.groundTruth === "ai" || i.groundTruth === "human"),
  );
  const positives = binary.filter((i) => i.groundTruth === "ai");
  const negatives = binary.filter((i) => i.groundTruth === "human");

  if (positives.length === 0 || negatives.length === 0) {
    return {
      positiveCount: positives.length,
      negativeCount: negatives.length,
      rocAuc: null,
      prAuc: null,
      rocCurve: [],
      prCurve: [],
      note: "ROC-AUC and PR-AUC require at least one labeled AI positive and one labeled Human negative sample.",
    };
  }

  const distinctScores = Array.from(new Set(binary.map((b) => b.aiLikelihood))).sort(
    (a, b) => b - a,
  );
  const thresholds = [101, ...distinctScores, -1];

  const rocCurve: RocCurvePoint[] = [];
  const prCurve: PrCurvePoint[] = [];

  for (const t of thresholds) {
    let tp = 0;
    let fp = 0;
    let tn = 0;
    let fn = 0;
    for (const s of binary) {
      const predPositive = s.aiLikelihood >= t;
      if (s.groundTruth === "ai") {
        if (predPositive) tp += 1;
        else fn += 1;
      } else {
        if (predPositive) fp += 1;
        else tn += 1;
      }
    }
    const tpr = roundTo(tp / positives.length, 4);
    const fpr = roundTo(fp / negatives.length, 4);
    const recall = tpr;
    const precision = tp + fp > 0 ? roundTo(tp / (tp + fp), 4) : 1.0;

    rocCurve.push({ threshold: t, tpr, fpr, tp, fp, tn, fn });
    prCurve.push({ threshold: t, precision, recall });
  }

  // Trapezoidal integration over sorted FPR (ROC) and sorted recall (PR)
  const sortedRoc = [...rocCurve].sort((a, b) => a.fpr - b.fpr || a.tpr - b.tpr);
  let rocAuc = 0;
  for (let i = 1; i < sortedRoc.length; i += 1) {
    const prev = sortedRoc[i - 1]!;
    const curr = sortedRoc[i]!;
    rocAuc += ((curr.fpr - prev.fpr) * (curr.tpr + prev.tpr)) / 2;
  }

  const sortedPr = [...prCurve].sort((a, b) => a.recall - b.recall || b.precision - a.precision);
  let prAuc = 0;
  for (let i = 1; i < sortedPr.length; i += 1) {
    const prev = sortedPr[i - 1]!;
    const curr = sortedPr[i]!;
    prAuc += ((curr.recall - prev.recall) * (curr.precision + prev.precision)) / 2;
  }

  return {
    positiveCount: positives.length,
    negativeCount: negatives.length,
    rocAuc: roundTo(Math.max(0, Math.min(1, rocAuc)), 4),
    prAuc: roundTo(Math.max(0, Math.min(1, prAuc)), 4),
    rocCurve,
    prCurve,
    note:
      positives.length < 10 || negatives.length < 10
        ? "Small sample count limits statistical reliability of ROC/PR curves."
        : "Measured across binary AI vs Human evaluation set.",
  };
}

/**
 * Assesses probability calibration readiness and computes ECE / Brier score.
 * Never certifies calibration when decisive sample size is below statistical minimum.
 */
export function evaluateCalibration(items: BenchmarkItem[]): CalibrationAuditResult {
  const binary = items.filter(
    (i) => !i.failedDecode && (i.groundTruth === "ai" || i.groundTruth === "human"),
  );
  const pos = binary.filter((i) => i.groundTruth === "ai").length;
  const neg = binary.filter((i) => i.groundTruth === "human").length;

  const binEdges: Array<[number, number, string]> = [
    [0, 0.2, "0-20%"],
    [0.2, 0.4, "20-40%"],
    [0.4, 0.6, "40-60%"],
    [0.6, 0.8, "60-80%"],
    [0.8, 1.01, "80-100%"],
  ];

  const bins: CalibrationBin[] = [];
  let brierSum = 0;
  let ece = 0;

  for (const s of binary) {
    const p = Math.max(0, Math.min(1, s.aiLikelihood / 100));
    const y = s.groundTruth === "ai" ? 1 : 0;
    brierSum += (p - y) ** 2;
  }

  for (const [minR, maxR, label] of binEdges) {
    const inBin = binary.filter((s) => {
      const p = s.aiLikelihood / 100;
      return p >= minR && p < maxR;
    });
    if (inBin.length === 0) {
      bins.push({
        binLabel: label,
        rangeMin: minR,
        rangeMax: Math.min(1, maxR),
        count: 0,
        meanPredictedProb: 0,
        empiricalAiRate: 0,
      });
      continue;
    }
    const meanP = inBin.reduce((acc, s) => acc + s.aiLikelihood / 100, 0) / inBin.length;
    const empRate = inBin.filter((s) => s.groundTruth === "ai").length / inBin.length;
    ece += (inBin.length / Math.max(1, binary.length)) * Math.abs(empRate - meanP);
    bins.push({
      binLabel: label,
      rangeMin: minR,
      rangeMax: Math.min(1, maxR),
      count: inBin.length,
      meanPredictedProb: roundTo(meanP, 4),
      empiricalAiRate: roundTo(empRate, 4),
    });
  }

  const brierScore = binary.length > 0 ? roundTo(brierSum / binary.length, 4) : null;
  const expectedCalibrationError = binary.length > 0 ? roundTo(ece, 4) : null;

  const supported =
    binary.length >= CALIBRATION_MIN_DECISIVE_SAMPLES &&
    pos >= CALIBRATION_MIN_PER_CLASS &&
    neg >= CALIBRATION_MIN_PER_CLASS;

  return {
    calibrationSupported: supported,
    sampleCount: binary.length,
    positiveCount: pos,
    negativeCount: neg,
    brierScore,
    expectedCalibrationError,
    recommendedMethod: supported ? "platt_scaling" : "none_insufficient_data",
    bins,
    reason: supported
      ? `Dataset meets minimum statistical calibration threshold (${binary.length} samples: ${pos} AI, ${neg} Human). Platt logistic scaling can be fitted on validation split with holdout verification.`
      : `Probability calibration not justified: requires >= ${CALIBRATION_MIN_DECISIVE_SAMPLES} binary samples and >= ${CALIBRATION_MIN_PER_CLASS} per class (observed: ${binary.length} total, ${pos} AI, ${neg} Human). Scores must remain labeled uncalibrated.`,
  };
}

function countClassDistribution(items: BenchmarkItem[]): Record<GroundTruthClass, number> {
  const counts: Record<GroundTruthClass, number> = {
    ai: 0,
    human: 0,
    edited: 0,
    unknown: 0,
  };
  for (const item of items) {
    counts[item.groundTruth] = (counts[item.groundTruth] ?? 0) + 1;
  }
  return counts;
}

function sliceByKey(
  items: BenchmarkItem[],
  getKey: (item: BenchmarkItem) => string,
): StratifiedSliceMetrics[] {
  const groups = new Map<string, BenchmarkItem[]>();
  for (const item of items) {
    const key = getKey(item);
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  return Array.from(groups.entries()).map(([sliceKey, groupItems]) => ({
    sliceKey,
    sampleCount: groupItems.length,
    classDistribution: countClassDistribution(groupItems),
    metrics: calculateBenchmarkMetrics(groupItems),
    curves: computeRocAndPrCurves(groupItems),
  }));
}

/**
 * Generates comprehensive stratified benchmark evaluation including category/format/transformation/split
 * slices, ROC/PR curves, calibration diagnostics, and itemized failure cases.
 */
export function calculateStratifiedBenchmarkReport(
  items: BenchmarkItem[],
): StratifiedBenchmarkReport {
  const overall = calculateBenchmarkMetrics(items);
  const curves = computeRocAndPrCurves(items);
  const calibration = evaluateCalibration(items);
  const classDistribution = countClassDistribution(items);

  const failureCases: BenchmarkFailureCase[] = [];
  for (const item of items) {
    if (item.failedDecode) {
      failureCases.push({
        id: item.id,
        filename: item.filename,
        groundTruth: item.groundTruth,
        predictedVerdict: item.predictedVerdict,
        aiLikelihood: item.aiLikelihood,
        format: item.format,
        transformation: item.transformation,
        modality: item.modality,
        category: "decode_failure",
        detail: item.failureReason ?? "Image failed safe header or pixel decoding.",
      });
    } else if (item.groundTruth === "human" && item.predictedVerdict === "likely_ai_generated") {
      failureCases.push({
        id: item.id,
        filename: item.filename,
        groundTruth: item.groundTruth,
        predictedVerdict: item.predictedVerdict,
        aiLikelihood: item.aiLikelihood,
        format: item.format,
        transformation: item.transformation,
        modality: item.modality,
        category: "false_positive",
        detail: `Human image misclassified as AI-generated (index=${item.aiLikelihood}/100).`,
      });
    } else if (item.groundTruth === "ai" && item.predictedVerdict === "likely_human_created") {
      failureCases.push({
        id: item.id,
        filename: item.filename,
        groundTruth: item.groundTruth,
        predictedVerdict: item.predictedVerdict,
        aiLikelihood: item.aiLikelihood,
        format: item.format,
        transformation: item.transformation,
        modality: item.modality,
        category: "false_negative",
        detail: `AI image misclassified as human-created (index=${item.aiLikelihood}/100).`,
      });
    } else if (item.predictedVerdict === "inconclusive") {
      failureCases.push({
        id: item.id,
        filename: item.filename,
        groundTruth: item.groundTruth,
        predictedVerdict: item.predictedVerdict,
        aiLikelihood: item.aiLikelihood,
        format: item.format,
        transformation: item.transformation,
        modality: item.modality,
        category: "abstention",
        detail: `Detector abstained with verdict=inconclusive (index=${item.aiLikelihood}/100).`,
      });
    }
  }

  return {
    overall,
    curves,
    calibration,
    classDistribution,
    byCategory: sliceByKey(items, (i) => i.groundTruth),
    byFormat: sliceByKey(items, (i) => i.format ?? "UNKNOWN"),
    byTransformation: sliceByKey(items, (i) => i.transformation ?? "none"),
    byModality: sliceByKey(items, (i) => i.modality ?? "unknown"),
    bySplit: sliceByKey(items, (i) => i.split ?? "dev"),
    failureCases,
  };
}

/**
 * Empirically audits individual forensic features (discrimination power vs noise)
 * and computes pairwise Pearson correlations to surface collinearity / redundant signals.
 */
export function evaluateFeatureDiscrimination(
  samples: ExtractedNumericFeatureSample[],
  featureNames: string[],
  correlationThreshold = 0.85,
): FeatureAuditReport {
  const evaluatedFeatures: FeatureEvaluationEntry[] = [];
  const binarySamples = samples.filter((s) => s.groundTruth === "ai" || s.groundTruth === "human");

  const statsOf = (vals: number[]) => {
    const n = vals.length;
    if (n === 0) return { mean: 0, stdev: 0 };
    const mean = vals.reduce((a, b) => a + b, 0) / n;
    const varSum = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
    return { mean, stdev: Math.sqrt(varSum) };
  };

  for (const feature of featureNames) {
    const aiVals = binarySamples
      .filter((s) => s.groundTruth === "ai")
      .map((s) => s.features[feature])
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const humanVals = binarySamples
      .filter((s) => s.groundTruth === "human")
      .map((s) => s.features[feature])
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));

    const validSampleCount = aiVals.length + humanVals.length;
    if (aiVals.length < 1 || humanVals.length < 1) {
      evaluatedFeatures.push({
        feature,
        validSampleCount,
        aiMean: aiVals.length > 0 ? roundTo(statsOf(aiVals).mean, 3) : null,
        aiStdDev: aiVals.length > 0 ? roundTo(statsOf(aiVals).stdev, 3) : null,
        humanMean: humanVals.length > 0 ? roundTo(statsOf(humanVals).mean, 3) : null,
        humanStdDev: humanVals.length > 0 ? roundTo(statsOf(humanVals).stdev, 3) : null,
        fisherDiscriminantRatio: null,
        singleFeatureRocAuc: null,
        utilityAssessment: "insufficient_samples",
        limitations: "Requires at least 1 AI and 1 Human sample for class comparison.",
      });
      continue;
    }

    const aiStats = statsOf(aiVals);
    const humanStats = statsOf(humanVals);
    const denom = Math.sqrt(aiStats.stdev ** 2 + humanStats.stdev ** 2);
    const fisher =
      denom > 1e-9
        ? roundTo(Math.abs(aiStats.mean - humanStats.mean) / denom, 3)
        : aiStats.mean === humanStats.mean
          ? 0
          : null;

    // Directional max-AUC for single scalar feature (handles either higher=AI or lower=AI)
    let pairs = 0;
    let wins = 0;
    for (const a of aiVals) {
      for (const h of humanVals) {
        pairs += 1;
        if (a > h) wins += 1;
        else if (a === h) wins += 0.5;
      }
    }
    const rawAuc = pairs > 0 ? wins / pairs : 0.5;
    const singleFeatureRocAuc =
      aiVals.length >= 2 && humanVals.length >= 2 ? roundTo(Math.max(rawAuc, 1 - rawAuc), 3) : null;

    const enoughSamples = aiVals.length >= 3 && humanVals.length >= 3;
    evaluatedFeatures.push({
      feature,
      validSampleCount,
      aiMean: roundTo(aiStats.mean, 3),
      aiStdDev: roundTo(aiStats.stdev, 3),
      humanMean: roundTo(humanStats.mean, 3),
      humanStdDev: roundTo(humanStats.stdev, 3),
      fisherDiscriminantRatio: fisher,
      singleFeatureRocAuc,
      utilityAssessment: !enoughSamples
        ? "insufficient_samples"
        : (fisher ?? 0) >= 0.7 && (singleFeatureRocAuc ?? 0) >= 0.7
          ? "promising_signal"
          : "weak_or_redundant",
      limitations: !enoughSamples
        ? `Sample size (AI=${aiVals.length}, Human=${humanVals.length}) too small to generalize single-feature discrimination.`
        : "Single scalar feature reflects modality/scene variance and must not be used standalone.",
    });
  }

  // Pairwise Pearson correlation across all valid numeric feature vectors
  const correlatedPairs: FeatureCorrelationPair[] = [];
  for (let i = 0; i < featureNames.length; i += 1) {
    for (let j = i + 1; j < featureNames.length; j += 1) {
      const fA = featureNames[i]!;
      const fB = featureNames[j]!;
      const paired: Array<[number, number]> = [];
      for (const s of samples) {
        const va = s.features[fA];
        const vb = s.features[fB];
        if (
          typeof va === "number" &&
          Number.isFinite(va) &&
          typeof vb === "number" &&
          Number.isFinite(vb)
        ) {
          paired.push([va, vb]);
        }
      }
      if (paired.length < 3) continue;
      const meanA = paired.reduce((acc, p) => acc + p[0], 0) / paired.length;
      const meanB = paired.reduce((acc, p) => acc + p[1], 0) / paired.length;
      let num = 0;
      let denA = 0;
      let denB = 0;
      for (const [va, vb] of paired) {
        const da = va - meanA;
        const db = vb - meanB;
        num += da * db;
        denA += da * da;
        denB += db * db;
      }
      const den = Math.sqrt(denA * denB);
      if (den <= 1e-12) continue;
      const r = roundTo(Math.max(-1, Math.min(1, num / den)), 3);
      const redundant = Math.abs(r) >= correlationThreshold;
      correlatedPairs.push({ featureA: fA, featureB: fB, pearsonR: r, redundant });
    }
  }

  const redundantPairs = correlatedPairs.filter((p) => p.redundant);
  const warnings: string[] = [];
  if (binarySamples.length < 20) {
    warnings.push(
      `Only ${binarySamples.length} binary samples available; feature separation metrics are exploratory only.`,
    );
  }
  if (redundantPairs.length > 0) {
    warnings.push(
      `Detected ${redundantPairs.length} highly correlated feature pair(s) (|r| >= ${correlationThreshold}); aggregating them linearly risks double-counting.`,
    );
  }

  return {
    evaluatedFeatures,
    correlatedPairs: redundantPairs,
    redundantPairCount: redundantPairs.length,
    warnings,
  };
}

export type LabeledImageFixture = BenchmarkItem;

export function formatBenchmarkReport(metrics: BenchmarkMetrics): string {
  if (metrics.benchmarkStatus === "PENDING_LABELED_DATASET") {
    return [
      `### Benchmark Status: PENDING LABELED DATASET`,
      `Benchmark performance: Not measured — labeled evaluation dataset required.`,
      `Zero samples certified; metrics will be calculated when labeled fixtures are evaluated.`,
    ].join("\n");
  }
  return [
    `### Benchmark Status: MEASURED`,
    `- Total Samples Evaluated: ${metrics.totalEvaluated}`,
    `- Decisive Evaluations: ${metrics.decisiveEvaluated}`,
    `- Accuracy: ${metrics.accuracy !== null ? (metrics.accuracy * 100).toFixed(1) + "%" : "N/A"}`,
    `- Precision: ${metrics.precision !== null ? (metrics.precision * 100).toFixed(1) + "%" : "N/A"}`,
    `- Recall: ${metrics.recall !== null ? (metrics.recall * 100).toFixed(1) + "%" : "N/A"}`,
    `- F1 Score: ${metrics.f1Score ?? "N/A"}`,
    `- False Positive Rate: ${metrics.falsePositiveRate !== null ? (metrics.falsePositiveRate * 100).toFixed(1) + "%" : "N/A"}`,
    `- False Negative Rate: ${metrics.falseNegativeRate !== null ? (metrics.falseNegativeRate * 100).toFixed(1) + "%" : "N/A"}`,
    `- Abstention Rate: ${(metrics.abstentionRate * 100).toFixed(1)}%`,
    `- Confusion Matrix: TP=${metrics.confusionMatrix.tp}, FP=${metrics.confusionMatrix.fp}, TN=${metrics.confusionMatrix.tn}, FN=${metrics.confusionMatrix.fn}, Inconclusive=${metrics.confusionMatrix.inconclusive}`,
  ].join("\n");
}
