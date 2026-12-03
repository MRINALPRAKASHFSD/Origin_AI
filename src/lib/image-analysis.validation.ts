import { z } from "zod";
import type {
  AnomalyDetectionReport,
  ContentModalityAssessment,
  ImageAnalysisResult,
  ImageFileProperties,
  ImageQualityMetrics,
  ImageForensicIndicators,
  ImageForensicSignal,
  ImageEvidenceSignal,
  ImageFinding,
  EvidenceQuality,
  ImageDetectionVerdict,
  MetricApplicabilityEntry,
  MetricApplicabilityStatus,
  MetricProvenanceRecord,
  SignalCategory,
  EvidenceAssessment,
  SignalStrength,
  ImageSignalAggregation,
} from "./image-analysis";
import { buildEvidenceTaxonomy, buildUncalibratedScoreSemantics } from "./image-metrics";

export const RawEvidenceSignalSchema = z.object({
  category: z
    .string()
    .transform((v) => {
      const lower = v.toLowerCase().replace(/[\s-]/g, "_").trim();
      if (
        [
          "texture_pixel",
          "geometry",
          "lighting",
          "anatomy",
          "typography",
          "scene_semantics",
          "provenance_metadata",
          "general",
        ].includes(lower)
      ) {
        return lower as SignalCategory;
      }
      if (lower.includes("texture") || lower.includes("pixel")) return "texture_pixel";
      if (lower.includes("geom") || lower.includes("persp")) return "geometry";
      if (lower.includes("light") || lower.includes("shadow")) return "lighting";
      if (lower.includes("anat") || lower.includes("hand") || lower.includes("face"))
        return "anatomy";
      if (lower.includes("typo") || lower.includes("text") || lower.includes("glyph"))
        return "typography";
      if (lower.includes("scene") || lower.includes("semant")) return "scene_semantics";
      if (lower.includes("meta") || lower.includes("prov")) return "provenance_metadata";
      return "general";
    })
    .default("general"),
  signal: z.string().min(1).max(180).optional(),
  title: z.string().min(1).max(180).optional(),
  assessment: z
    .string()
    .optional()
    .transform((v) => {
      if (!v) return undefined;
      const lower = v.toLowerCase().trim();
      if (lower.includes("ai") || lower.includes("synth")) return "supporting_ai" as const;
      if (lower.includes("human") || lower.includes("natural")) return "supporting_human" as const;
      return "inconclusive" as const;
    }),
  strength: z
    .string()
    .optional()
    .transform((v) => {
      if (!v) return "medium" as const;
      const lower = v.toLowerCase().trim();
      if (lower.includes("high") || lower.includes("strong")) return "high" as const;
      if (lower.includes("low") || lower.includes("weak")) return "low" as const;
      return "medium" as const;
    })
    .default("medium"),
  scoreContribution: z
    .number()
    .nullish()
    .transform((v) => (typeof v === "number" ? v : undefined)),
  explanation: z.string().min(1).max(1500).optional(),
  observation: z.string().min(1).max(1500).optional(),
  location: z
    .string()
    .max(200)
    .nullish()
    .transform((v) => (typeof v === "string" && v.trim() ? v.trim() : "Global scene")),
  severity: z
    .string()
    .optional()
    .transform((v) => {
      if (!v) return "MEDIUM";
      const u = v.toUpperCase().trim();
      return u === "HIGH" || u === "LOW" ? u : "MEDIUM";
    })
    .default("MEDIUM"),
  confidence: z
    .string()
    .optional()
    .transform((v) => {
      if (!v) return "MEDIUM";
      const u = v.toUpperCase().trim();
      return u === "HIGH" || u === "LOW" ? u : "MEDIUM";
    })
    .default("MEDIUM"),
});

export const RawForensicSignalSchema = z.object({
  category: z
    .string()
    .transform((v) => v.toLowerCase().trim())
    .pipe(
      z
        .enum([
          "geometry",
          "lighting",
          "texture",
          "artifacts",
          "typography",
          "anatomy",
          "physics",
          "general",
        ])
        .catch("general"),
    ),
  title: z.string().min(1).max(180),
  observation: z.string().min(1).max(1500),
  location: z
    .string()
    .max(200)
    .nullish()
    .transform((v) => (typeof v === "string" && v.trim() ? v.trim() : "Global scene")),
  severity: z
    .string()
    .transform((v) => v.toUpperCase().trim())
    .pipe(z.enum(["LOW", "MEDIUM", "HIGH"]).catch("MEDIUM")),
  confidence: z
    .string()
    .transform((v) => v.toUpperCase().trim())
    .pipe(z.enum(["LOW", "MEDIUM", "HIGH"]).catch("MEDIUM")),
});

export const ImageFindingSchema = z.object({
  title: z.string().min(1).max(180),
  category: z
    .enum(["geometry", "lighting", "texture", "artifacts", "semantics", "general"])
    .default("general"),
  significance: z.enum(["high", "medium", "low"]).default("medium"),
  detail: z.string().min(1).max(1500),
});

export const ImageRegionFindingSchema = z.object({
  region: z.string().min(1).max(120),
  assessment: z.enum(["ai", "human", "uncertain"]),
  detail: z.string().min(1).max(800),
});

export const RawImageAnalysisSchema = z.object({
  verdict: z
    .string()
    .transform((v) => {
      const lower = v.toLowerCase().replace(/-/g, "_").trim();
      if (lower === "likely_ai" || lower === "likely_ai_generated") return "likely_ai_generated";
      if (lower === "likely_human" || lower === "likely_human_created")
        return "likely_human_created";
      if (lower === "mixed") return "mixed";
      return "inconclusive";
    })
    .pipe(
      z.enum([
        "likely_ai_generated",
        "likely_human_created",
        "inconclusive",
        "likely_ai",
        "likely_human",
        "mixed",
      ]),
    ),
  aiLikelihood: z
    .number()
    .nullish()
    .transform((val) =>
      typeof val === "number"
        ? val > 0 && val <= 1.0
          ? Math.round(val * 100)
          : Math.round(val)
        : undefined,
    ),
  ai_likelihood: z
    .number()
    .nullish()
    .transform((val) =>
      typeof val === "number"
        ? val > 0 && val <= 1.0
          ? Math.round(val * 100)
          : Math.round(val)
        : undefined,
    ),
  confidence: z
    .string()
    .transform((v) => v.toLowerCase().trim())
    .pipe(z.enum(["low", "medium", "high"])),
  evidenceQuality: z
    .string()
    .nullish()
    .transform((v) => (typeof v === "string" && v.trim() ? v.toUpperCase().trim() : "GOOD"))
    .pipe(z.enum(["INSUFFICIENT", "LIMITED", "GOOD", "STRONG"]).catch("LIMITED")),
  summary: z.string().min(10).max(3000),
  evidenceSignals: z
    .array(RawEvidenceSignalSchema)
    .nullish()
    .transform((v) => v ?? []),
  signals: z
    .array(RawForensicSignalSchema)
    .nullish()
    .transform((v) => v ?? []),
  findings: z
    .array(ImageFindingSchema)
    .nullish()
    .transform((v) => v ?? []),
  regions: z
    .array(ImageRegionFindingSchema)
    .nullish()
    .transform((v) => v ?? []),
  supportingEvidence: z
    .array(z.string().max(1000))
    .nullish()
    .transform((v) => v ?? []),
  contradictoryEvidence: z
    .array(z.string().max(1000))
    .nullish()
    .transform((v) => v ?? []),
  limitations: z
    .array(z.string().max(1000))
    .nullish()
    .transform((v) => v ?? []),
  abstentionReason: z
    .string()
    .max(1000)
    .nullish()
    .transform((v) => (typeof v === "string" && v.trim() ? v.trim() : undefined)),
  quality: z
    .object({
      compressionIndicators: z.string().default("Evaluated from container encoding markers."),
      noiseIndicators: z.string().default("Not evaluated as isolated sensor noise."),
      sharpnessBlur: z.string().default("Not evaluated."),
      visualConsistency: z.string().default("Qualitative global coherence evaluated."),
    })
    .nullish()
    .transform((v) => v ?? undefined),
  forensics: z
    .object({
      syntheticGeneration: z
        .object({
          detected: z.boolean().default(false),
          confidence: z.enum(["low", "medium", "high"]).default("medium"),
          indicators: z.array(z.string()).default([]),
        })
        .default({ detected: false, confidence: "medium", indicators: [] }),
      manipulation: z
        .object({
          detected: z.boolean().default(false),
          confidence: z.enum(["low", "medium", "high"]).default("low"),
          indicators: z.array(z.string()).default([]),
        })
        .default({ detected: false, confidence: "low", indicators: [] }),
      artifacts: z
        .object({
          detected: z.boolean().default(false),
          indicators: z.array(z.string()).default([]),
        })
        .default({ detected: false, indicators: [] }),
      edgeConsistency: z.string().default("Qualitative edge evaluation not provided."),
      textureConsistency: z.string().default("Qualitative texture evaluation not provided."),
      lightingShadowConsistency: z
        .string()
        .default("Qualitative lighting/shadow evaluation not provided."),
      geometryPerspective: z.string().default("Qualitative geometry evaluation not provided."),
      repeatedPatterns: z.string().default("No repetitive tiling reported."),
    })
    .optional(),
  metadataObservations: z.array(z.string()).default([]),
});

function resolveSignalApplicability(
  category: SignalCategory,
  signalText: string,
  applicabilityMap?: Record<string, MetricApplicabilityEntry>,
): { status: MetricApplicabilityStatus; reason?: string } {
  if (!applicabilityMap) return { status: "applicable" };

  let key: string | undefined;
  if (category === "lighting") key = "lighting_shadow_physics";
  else if (category === "geometry") key = "perspective_geometry";
  else if (category === "anatomy") key = "anatomy_proportions";
  else if (category === "typography") key = "typography_glyphs";
  else if (category === "texture_pixel") {
    key = /sensor|iso|bayer|grain|prnu/i.test(signalText)
      ? "sensor_noise_profile"
      : "laplacian_spatial_variance";
  }

  if (!key || !applicabilityMap[key]) return { status: "applicable" };
  return {
    status: applicabilityMap[key]!.status,
    reason: applicabilityMap[key]!.reason,
  };
}

function resolveCorrelationGroup(category: SignalCategory, signalText: string): string {
  if (category === "lighting") return "photometric";
  if (
    category === "geometry" ||
    /perspective|vanishing|boundary|edge continuity|structural consistency/i.test(signalText)
  ) {
    return "geometric";
  }
  if (category === "texture_pixel") return "surface_texture";
  if (category === "anatomy" || category === "scene_semantics") return "semantic_anatomy";
  if (category === "typography") return "typography";
  if (category === "provenance_metadata") return "provenance";
  return "general";
}

/**
 * Deterministically aggregates multiple forensic evidence signals into
 * an uncalibrated heuristic AI-Likelihood Index (0-100) and decides whether to abstain.
 * Applies modality-aware applicability gating and correlation dampening across shared clusters.
 */
export function aggregateEvidenceSignals(
  inputSignals: Array<{
    category: SignalCategory;
    signal: string;
    assessment?: EvidenceAssessment | undefined;
    strength: SignalStrength;
    explanation: string;
    location?: string | null | undefined;
  }>,
  _initialVerdict: string,
  context?: {
    modality?: ContentModalityAssessment | undefined;
    applicability?: Record<string, MetricApplicabilityEntry> | undefined;
  },
): {
  evidenceSignals: ImageEvidenceSignal[];
  aiLikelihood: number;
  verdict: ImageDetectionVerdict;
  confidence: "low" | "medium" | "high";
  evidenceQuality: EvidenceQuality;
  aggregation: ImageSignalAggregation;
  abstentionReason?: string | undefined;
} {
  const groupCounts: Record<string, number> = {};
  const independentGroups = new Set<string>();
  let dampeningApplied = false;
  const dampeningReasons = new Set<string>();

  const evidenceSignals: ImageEvidenceSignal[] = [];
  let supportingAiCount = 0;
  let supportingHumanCount = 0;
  let inconclusiveCount = 0;
  let strongAiIndicators = 0;
  let strongHumanIndicators = 0;
  let ignoredInapplicableCount = 0;

  let totalScoreDelta = 0;

  for (const item of inputSignals) {
    const signalText = `${item.explanation} ${item.signal}`;
    const app = resolveSignalApplicability(item.category, signalText, context?.applicability);

    // 1. Determine assessment without circular fallback to initialVerdict
    let assessment: EvidenceAssessment = item.assessment ?? "inconclusive";
    if (!item.assessment) {
      const lowerExpl = signalText.toLowerCase();
      if (
        lowerExpl.includes("synthetic") ||
        lowerExpl.includes("generative") ||
        lowerExpl.includes("morph") ||
        lowerExpl.includes("hallucinat") ||
        lowerExpl.includes("diffusion") ||
        lowerExpl.includes("unnatural") ||
        lowerExpl.includes("artifact")
      ) {
        assessment = "supporting_ai";
      } else if (
        lowerExpl.includes("natural") ||
        lowerExpl.includes("sensor noise") ||
        lowerExpl.includes("camera") ||
        lowerExpl.includes("optical") ||
        lowerExpl.includes("coherent") ||
        lowerExpl.includes("pores")
      ) {
        assessment = "supporting_human";
      } else {
        assessment = "inconclusive";
      }
    }

    // 2. Modality-aware gating: inapplicable or unmeasured signals contribute 0
    if (app.status === "not_applicable" || app.status === "not_measured") {
      ignoredInapplicableCount += 1;
      inconclusiveCount += 1;
      evidenceSignals.push({
        category: item.category,
        signal: item.signal,
        assessment: "inconclusive",
        strength: item.strength,
        scoreContribution: 0,
        explanation: item.explanation,
        location: item.location ?? "Global scene",
        applicability: app.status,
        applicabilityReason: app.reason,
        evidenceClass: "not_applicable",
      });
      continue;
    }

    // 3. Correlation group dampening
    const group = resolveCorrelationGroup(item.category, signalText);
    let dampFactor = 1.0;
    let appliedCorrelationGroup: string | undefined;

    if (assessment !== "inconclusive" && group !== "general") {
      groupCounts[group] = (groupCounts[group] ?? 0) + 1;
      if (groupCounts[group]! > 1) {
        dampFactor = 0.5;
        dampeningApplied = true;
        appliedCorrelationGroup = group;
        if (group === "photometric") {
          dampeningReasons.add(
            "Photometric / lighting cluster dampening applied to prevent over-weighting.",
          );
        } else if (group === "geometric") {
          dampeningReasons.add("Geometric / structural cluster dampening applied.");
        } else {
          dampeningReasons.add(
            `Correlated cluster dampening (${group}) applied to prevent double-counting.`,
          );
        }
      }
      if (app.status === "partially_applicable") {
        dampFactor *= 0.5;
      }
    }

    // 4. Base points by strength
    let basePoints = item.strength === "high" ? 16 : item.strength === "medium" ? 10 : 4;

    // Correct text or ordinary metadata never proves authorship
    if (item.category === "provenance_metadata") {
      basePoints = 0;
    } else if (item.category === "typography" && assessment === "supporting_human") {
      basePoints = Math.min(basePoints, 4);
    }

    let scoreContribution = 0;
    if (basePoints === 0 || assessment === "inconclusive") {
      inconclusiveCount += 1;
    } else if (assessment === "supporting_ai") {
      supportingAiCount += 1;
      if (item.strength === "high" && app.status === "applicable") strongAiIndicators += 1;
      independentGroups.add(group);
      scoreContribution = Math.round(basePoints * dampFactor);
      totalScoreDelta += scoreContribution;
    } else if (assessment === "supporting_human") {
      supportingHumanCount += 1;
      if (item.strength === "high" && app.status === "applicable") strongHumanIndicators += 1;
      independentGroups.add(group);
      scoreContribution = -Math.round(basePoints * dampFactor);
      totalScoreDelta += scoreContribution;
    }

    const evidenceClass =
      assessment === "inconclusive"
        ? "interpretative_observation"
        : item.category === "provenance_metadata" ||
            (item.category === "typography" && assessment === "supporting_human")
          ? "contextual_observation"
          : "potential_forensic_indicator";

    evidenceSignals.push({
      category: item.category,
      signal: item.signal,
      assessment,
      strength: item.strength,
      scoreContribution,
      explanation: item.explanation,
      location: item.location ?? "Global scene",
      correlationGroup: appliedCorrelationGroup,
      applicability: app.status,
      applicabilityReason: app.reason,
      evidenceClass,
    });
  }

  // 5. Bounded uncalibrated raw heuristic score around neutral 50
  const rawAiScore = Math.min(95, Math.max(5, 50 + totalScoreDelta));

  // 6. Evidence Quality categorization
  let evidenceQuality: EvidenceQuality = "LIMITED";
  const decisiveCount = supportingAiCount + supportingHumanCount;
  const independentGroupsCount = independentGroups.size;
  if (decisiveCount === 0) {
    evidenceQuality = "INSUFFICIENT";
  } else if (
    independentGroupsCount >= 2 &&
    (strongAiIndicators >= 2 ||
      strongHumanIndicators >= 2 ||
      (decisiveCount >= 3 && (strongAiIndicators >= 1 || strongHumanIndicators >= 1)))
  ) {
    evidenceQuality = "STRONG";
  } else if (decisiveCount >= 2) {
    evidenceQuality = "GOOD";
  } else {
    evidenceQuality = "LIMITED";
  }

  // 7. Decision, Confidence & Abstention Engine (uncalibrated heuristic semantics)
  let verdict: ImageDetectionVerdict;
  let confidence: "low" | "medium" | "high";
  let aiLikelihood: number;
  let abstentionReason: string | undefined;
  let confidenceBasis: string;

  // Case A: Insufficient evidence
  if (evidenceQuality === "INSUFFICIENT" || decisiveCount === 0) {
    verdict = "inconclusive";
    confidence = "low";
    aiLikelihood = 50;
    abstentionReason =
      "Insufficient decisive applicable visual evidence to establish an AI or Human classification. Independent signals do not meet minimum convergence requirements.";
    confidenceBasis = "Low confidence: zero decisive applicable evidence signals.";
  }
  // Case B: Contradictory evidence (both strong AI and strong Human indicators)
  else if (strongAiIndicators >= 1 && strongHumanIndicators >= 1) {
    confidence = "low";
    if (Math.abs(rawAiScore - 50) < 18) {
      verdict = "inconclusive";
      aiLikelihood = rawAiScore;
      abstentionReason =
        "Contradictory visual evidence: both high-strength synthetic indicators and authentic capture cues are detected simultaneously.";
    } else if (rawAiScore >= 65) {
      verdict = "likely_ai_generated";
      aiLikelihood = Math.min(95, Math.max(65, rawAiScore));
      abstentionReason = undefined;
    } else if (rawAiScore <= 35) {
      verdict = "likely_human_created";
      aiLikelihood = Math.max(5, Math.min(35, rawAiScore));
      abstentionReason = undefined;
    } else {
      verdict = "inconclusive";
      aiLikelihood = rawAiScore;
      abstentionReason = "Balanced contradictory signals prevent decisive classification.";
    }
    confidenceBasis =
      "Low confidence: contradictory high-strength signals present; uncalibrated heuristic index.";
  }
  // Case C: Convergent AI indicators (require >= 2 supporting signals; never rely on single isolated metric)
  else if (rawAiScore >= 60 && supportingAiCount >= 2) {
    verdict = "likely_ai_generated";
    confidence =
      evidenceQuality === "STRONG" && independentGroupsCount >= 2 && strongAiIndicators >= 1
        ? "high"
        : "medium";
    aiLikelihood = Math.min(95, Math.max(60, rawAiScore));
    abstentionReason = undefined;
    confidenceBasis = `Uncalibrated analytical agreement across ${supportingAiCount} signal(s) in ${independentGroupsCount} evidence group(s); not an empirically calibrated probability.`;
  }
  // Case D: Convergent Human indicators (require >= 2 supporting signals)
  else if (rawAiScore <= 40 && supportingHumanCount >= 2) {
    verdict = "likely_human_created";
    confidence =
      evidenceQuality === "STRONG" && independentGroupsCount >= 2 && strongHumanIndicators >= 1
        ? "high"
        : "medium";
    aiLikelihood = Math.max(5, Math.min(40, rawAiScore));
    abstentionReason = undefined;
    confidenceBasis = `Uncalibrated analytical agreement across ${supportingHumanCount} signal(s) in ${independentGroupsCount} evidence group(s); absence of AI cues does not prove human authorship.`;
  }
  // Case E: Moderate, single-signal, or ambiguous range -> abstain cleanly
  else {
    verdict = "inconclusive";
    confidence = "low";
    aiLikelihood = rawAiScore;
    abstentionReason =
      decisiveCount < 2
        ? "Single-signal or insufficient independent evidence; isolated indicators cannot establish authorship."
        : "Visual signals exhibit mixed or moderate characteristics without exceeding the decisive threshold.";
    confidenceBasis =
      "Low confidence: insufficient multi-group convergence for decisive classification.";
  }

  const scoreSemantics = buildUncalibratedScoreSemantics();
  const aggregation: ImageSignalAggregation = {
    supportingAiCount,
    supportingHumanCount,
    inconclusiveCount,
    strongAiIndicators,
    strongHumanIndicators,
    rawAiScore,
    dampeningApplied,
    dampeningReason: dampeningReasons.size > 0 ? Array.from(dampeningReasons).join(" ") : undefined,
    applicableSignalCount: inputSignals.length - ignoredInapplicableCount,
    ignoredInapplicableCount,
    independentGroupsCount,
    confidenceBasis,
    scoreSemantics,
  };

  return {
    evidenceSignals,
    aiLikelihood,
    verdict,
    confidence,
    evidenceQuality,
    aggregation,
    abstentionReason,
  };
}

export interface ParseImageAnalysisContext {
  contentModality?: ContentModalityAssessment | undefined;
  metricApplicability?: Record<string, MetricApplicabilityEntry> | undefined;
  measuredMetrics?: MetricProvenanceRecord[] | undefined;
  anomalyDetection?: AnomalyDetectionReport | undefined;
}

export function parseImageAnalysisJson(
  rawJson: string,
  fileProps: ImageFileProperties,
  resolutionAssessment: string,
  context?: ParseImageAnalysisContext,
): ImageAnalysisResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    const cleaned = rawJson.replace(/```(?:json)?\s*([\s\S]*?)\s*```/g, "$1").trim();
    parsed = JSON.parse(cleaned);
  }

  // Defensively normalize inputs if model outputs unexpected nested structures
  if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    const findings = obj["findings"];
    if (Array.isArray(findings)) {
      obj["findings"] = findings.map((f: unknown) => {
        if (typeof f === "string") {
          return {
            title: f.length > 80 ? f.slice(0, 77) + "..." : f,
            category: "general",
            significance: "medium",
            detail: f,
          };
        }
        return f;
      });
    }
    const signals = obj["signals"];
    if (Array.isArray(signals)) {
      obj["signals"] = signals.map((s: unknown) => {
        if (typeof s === "string") {
          return {
            category: "general",
            title: s.length > 80 ? s.slice(0, 77) + "..." : s,
            observation: s,
            location: "Global scene",
            severity: "MEDIUM",
            confidence: "MEDIUM",
          };
        }
        return s;
      });
    }
  }

  const validated = RawImageAnalysisSchema.parse(parsed);

  // Normalize incoming signals into structured candidate signals
  const rawCandidateSignals: Array<{
    category: SignalCategory;
    signal: string;
    assessment?: EvidenceAssessment | undefined;
    strength: SignalStrength;
    explanation: string;
    location?: string | null | undefined;
  }> = [];

  // If V2 evidenceSignals provided directly
  if (validated.evidenceSignals && validated.evidenceSignals.length > 0) {
    for (const s of validated.evidenceSignals) {
      rawCandidateSignals.push({
        category: s.category,
        signal: s.signal ?? s.title ?? "Forensic observation",
        assessment: s.assessment,
        strength: s.strength,
        explanation: s.explanation ?? s.observation ?? "",
        location: s.location,
      });
    }
  }
  // Otherwise adapt from signals
  else if (validated.signals && validated.signals.length > 0) {
    for (const s of validated.signals) {
      const cat = (
        s.category === "texture"
          ? "texture_pixel"
          : s.category === "artifacts"
            ? "texture_pixel"
            : s.category === "physics"
              ? "scene_semantics"
              : ["geometry", "lighting", "anatomy", "typography"].includes(s.category)
                ? s.category
                : "general"
      ) as SignalCategory;

      const strength: SignalStrength =
        s.severity === "HIGH" ? "high" : s.severity === "LOW" ? "low" : "medium";

      let assessment: EvidenceAssessment | undefined = undefined;
      if (s.severity === "HIGH") {
        assessment = "supporting_ai";
      } else if (s.severity === "LOW" && validated.verdict.toLowerCase().includes("human")) {
        assessment = "supporting_human";
      }

      rawCandidateSignals.push({
        category: cat,
        signal: s.title,
        assessment,
        strength,
        explanation: s.observation,
        location: s.location,
      });
    }
  }
  // Otherwise adapt from findings
  else if (validated.findings && validated.findings.length > 0) {
    for (const f of validated.findings) {
      const cat = (
        f.category === "texture" || f.category === "artifacts"
          ? "texture_pixel"
          : f.category === "semantics"
            ? "scene_semantics"
            : ["geometry", "lighting"].includes(f.category)
              ? f.category
              : "general"
      ) as SignalCategory;

      const strength: SignalStrength =
        f.significance === "high" ? "high" : f.significance === "low" ? "low" : "medium";

      let assessment: EvidenceAssessment | undefined = undefined;
      if (f.significance === "high") {
        assessment = "supporting_ai";
      } else if (f.significance === "low" && validated.verdict.toLowerCase().includes("human")) {
        assessment = "supporting_human";
      }

      rawCandidateSignals.push({
        category: cat,
        signal: f.title,
        assessment,
        strength,
        explanation: f.detail,
        location: "Global scene",
      });
    }
  }

  // Corroborate with supporting evidence if candidate signals are sparse (< 2)
  if (
    rawCandidateSignals.length < 2 &&
    validated.supportingEvidence &&
    validated.supportingEvidence.length > 0
  ) {
    for (const ev of validated.supportingEvidence) {
      const isAi = validated.verdict.toLowerCase().includes("ai");
      rawCandidateSignals.push({
        category: "scene_semantics",
        signal: "Corroborating visual evidence",
        assessment: isAi ? "supporting_ai" : "supporting_human",
        strength: "medium",
        explanation: ev,
        location: "Global scene",
      });
    }
  }

  // Run the multi-signal evidence aggregation engine with modality applicability gating
  const aggregated = aggregateEvidenceSignals(rawCandidateSignals, validated.verdict, {
    modality: context?.contentModality,
    applicability: context?.metricApplicability,
  });

  const finalLikelihood = aggregated.aiLikelihood;
  const scoreSemantics = aggregated.aggregation.scoreSemantics ?? buildUncalibratedScoreSemantics();

  const appMap = context?.metricApplicability;
  const modalityLabel = context?.contentModality?.detectedClass?.replace("_", " ");
  const naText = (key: string, fallback: string) => {
    const entry = appMap?.[key];
    if (!entry) return fallback;
    if (entry.status === "not_applicable") {
      return `Not applicable${modalityLabel ? ` for ${modalityLabel}` : ""} — ${entry.reason}`;
    }
    if (entry.status === "not_measured" || entry.status === "insufficient_data") {
      return `${entry.status === "not_measured" ? "Not measured" : "Insufficient data"} — ${entry.reason}`;
    }
    return fallback;
  };

  // Legacy mappings for backwards-compatible consumers
  const legacySignals: ImageForensicSignal[] = aggregated.evidenceSignals.map((es) => ({
    category: (["geometry", "lighting", "anatomy", "typography"].includes(es.category)
      ? es.category
      : es.category === "texture_pixel"
        ? "texture"
        : es.category === "scene_semantics"
          ? "physics"
          : "general") as ImageForensicSignal["category"],
    title: es.signal,
    observation: es.explanation,
    location: es.location ?? "Global scene",
    severity: (es.strength.toUpperCase() as ImageForensicSignal["severity"]) ?? "MEDIUM",
    confidence: (es.strength.toUpperCase() as ImageForensicSignal["confidence"]) ?? "MEDIUM",
  }));

  const legacyFindings: ImageFinding[] = aggregated.evidenceSignals.map((es) => ({
    title: es.signal,
    category: (["geometry", "lighting"].includes(es.category)
      ? es.category
      : es.category === "texture_pixel"
        ? "texture"
        : es.category === "scene_semantics"
          ? "semantics"
          : "general") as ImageFinding["category"],
    significance: es.strength,
    detail: es.explanation + (es.location ? ` [${es.location}]` : ""),
  }));

  const qualityMetrics: ImageQualityMetrics = {
    resolutionAssessment,
    compressionIndicators:
      validated.quality?.compressionIndicators ??
      "Evaluated from container encoding markers and header structure.",
    noiseIndicators: naText(
      "sensor_noise_profile",
      validated.quality?.noiseIndicators ??
        "Spatial variation measured; isolated physical sensor noise requires PRNU reference.",
    ),
    sharpnessBlur: naText(
      "optical_focus_dof",
      validated.quality?.sharpnessBlur ??
        "Qualitative focus plane transition only (not a standalone authorship metric).",
    ),
    visualConsistency:
      validated.quality?.visualConsistency ?? "Qualitative global visual coherence evaluated.",
  };

  const forensicIndicators: ImageForensicIndicators = {
    syntheticGeneration: validated.forensics?.syntheticGeneration ?? {
      detected: aggregated.verdict === "likely_ai_generated" || aggregated.verdict === "likely_ai",
      confidence: aggregated.confidence,
      indicators: aggregated.evidenceSignals
        .filter((s) => s.assessment === "supporting_ai" && s.applicability !== "not_applicable")
        .map((s) => s.signal),
    },
    manipulation: validated.forensics?.manipulation ?? {
      detected: aggregated.verdict === "mixed",
      confidence: "low",
      indicators: [],
    },
    artifacts: validated.forensics?.artifacts ?? {
      detected: aggregated.verdict === "likely_ai_generated",
      indicators: aggregated.evidenceSignals
        .filter((s) => s.category === "texture_pixel" && s.applicability !== "not_applicable")
        .map((s) => s.signal),
    },
    edgeConsistency:
      validated.forensics?.edgeConsistency ?? "Qualitative edge transitions evaluated.",
    textureConsistency:
      validated.forensics?.textureConsistency ?? "Qualitative surface texture evaluated.",
    lightingShadowConsistency: naText(
      "lighting_shadow_physics",
      validated.forensics?.lightingShadowConsistency ??
        "Qualitative lighting and shadow evaluation not provided.",
    ),
    geometryPerspective: naText(
      "perspective_geometry",
      validated.forensics?.geometryPerspective ??
        "Qualitative perspective geometry evaluation not provided.",
    ),
    repeatedPatterns:
      validated.forensics?.repeatedPatterns ?? "No repetitive tiling reported in visual review.",
  };

  const evidenceTaxonomy = buildEvidenceTaxonomy({
    fileProperties: fileProps,
    modality: context?.contentModality,
    applicability: context?.metricApplicability,
    measuredMetrics: context?.measuredMetrics,
    anomalyDetection: context?.anomalyDetection,
    evidenceSignals: aggregated.evidenceSignals,
  });

  const finalLimitations = Array.from(
    new Set([
      ...validated.limitations,
      "The AI-Likelihood Index is an uncalibrated heuristic score (0-100), not a calibrated statistical probability.",
      "Empirical detection benchmark performance has not been measured on an independently certified dataset.",
      ...(context?.anomalyDetection?.limitations ?? []),
    ]),
  );

  return {
    modality: "image",
    analysisStatus: "COMPLETED",
    verdict: aggregated.verdict,
    ai_likelihood: Math.min(100, Math.max(0, finalLikelihood)),
    aiLikelihood: Math.min(100, Math.max(0, finalLikelihood)),
    confidence: aggregated.confidence,
    evidenceQuality: aggregated.evidenceQuality,
    summary: validated.summary,
    contentModality: context?.contentModality,
    metricApplicability: context?.metricApplicability,
    measuredMetrics: context?.measuredMetrics,
    anomalyDetection: context?.anomalyDetection,
    evidenceTaxonomy,
    scoreSemantics,
    fileProperties: fileProps,
    qualityMetrics,
    forensicIndicators,
    signals: legacySignals,
    evidenceSignals: aggregated.evidenceSignals,
    signalAggregation: aggregated.aggregation,
    abstentionReason: aggregated.abstentionReason ?? validated.abstentionReason,
    findings: legacyFindings,
    regions: validated.regions,
    supportingEvidence: validated.supportingEvidence,
    contradictoryEvidence: validated.contradictoryEvidence,
    metadataObservations: validated.metadataObservations,
    limitations: finalLimitations,
  };
}
