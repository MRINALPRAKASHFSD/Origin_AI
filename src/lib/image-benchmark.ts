// Evaluation utility for Image Detection V2
// Calculates empirical benchmark metrics when labeled evaluation data exists.

export type GroundTruthClass = "ai" | "human" | "edited" | "unknown";

export type ImageDetectionVerdict = "likely_ai_generated" | "likely_human_created" | "inconclusive";

export interface BenchmarkItem {
  id: string;
  filename: string;
  groundTruth: GroundTruthClass;
  predictedVerdict: ImageDetectionVerdict;
  aiLikelihood: number; // 0 - 100
  confidence: "low" | "medium" | "high";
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

/**
 * Calculates empirical detection benchmark metrics.
 * Note: Decisive metrics (accuracy, precision, recall) evaluate samples where
 * ground truth is binary (AI vs Human) and the detector did not abstain.
 * Inconclusive predictions are counted towards the abstention rate.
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
    // Score distributions
    const d = dist[item.groundTruth];
    if (d) {
      d.count += 1;
      d.sum += item.aiLikelihood;
      d.min = Math.min(d.min, item.aiLikelihood);
      d.max = Math.max(d.max, item.aiLikelihood);
    }

    // Confidence mapping
    const confWeight =
      item.confidence === "high" ? 1.0 : item.confidence === "medium" ? 0.65 : 0.35;
    confidenceSum += confWeight;

    // Inconclusive handling
    if (item.predictedVerdict === "inconclusive") {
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
    decisiveEvaluated > 0
      ? Math.round(((matrix.tp + matrix.tn) / decisiveEvaluated) * 1000) / 1000
      : null;

  const precision =
    matrix.tp + matrix.fp > 0
      ? Math.round((matrix.tp / (matrix.tp + matrix.fp)) * 1000) / 1000
      : null;

  const recall =
    matrix.tp + matrix.fn > 0
      ? Math.round((matrix.tp / (matrix.tp + matrix.fn)) * 1000) / 1000
      : null;

  const f1Score =
    precision !== null && recall !== null && precision + recall > 0
      ? Math.round(((2 * precision * recall) / (precision + recall)) * 1000) / 1000
      : null;

  const falsePositiveRate =
    matrix.fp + matrix.tn > 0
      ? Math.round((matrix.fp / (matrix.fp + matrix.tn)) * 1000) / 1000
      : null;

  const falseNegativeRate =
    matrix.tp + matrix.fn > 0
      ? Math.round((matrix.fn / (matrix.tp + matrix.fn)) * 1000) / 1000
      : null;

  const abstentionRate = Math.round((matrix.inconclusive / total) * 1000) / 1000;
  const averageConfidence = Math.round((confidenceSum / total) * 1000) / 1000;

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
