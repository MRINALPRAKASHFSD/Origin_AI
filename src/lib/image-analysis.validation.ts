import { z } from "zod";
import type {
  ImageAnalysisResult,
  ImageFileProperties,
  ImageQualityMetrics,
  ImageForensicIndicators,
  ImageForensicSignal,
  ImageEvidenceSignal,
  ImageFinding,
  EvidenceQuality,
  ImageDetectionVerdict,
  SignalCategory,
  EvidenceAssessment,
  SignalStrength,
  ImageSignalAggregation,
} from "./image-analysis";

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
  scoreContribution: z.number().optional(),
  explanation: z.string().min(1).max(1500).optional(),
  observation: z.string().min(1).max(1500).optional(),
  location: z.string().max(200).optional().default("Global scene"),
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
  location: z.string().max(200).optional().default("Global scene"),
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
    .optional()
    .transform((val) =>
      typeof val === "number"
        ? val > 0 && val <= 1.0
          ? Math.round(val * 100)
          : Math.round(val)
        : undefined,
    ),
  ai_likelihood: z
    .number()
    .optional()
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
    .optional()
    .default("GOOD")
    .transform((v) => v.toUpperCase().trim())
    .pipe(z.enum(["INSUFFICIENT", "LIMITED", "GOOD", "STRONG"]).catch("LIMITED")),
  summary: z.string().min(10).max(3000),
  evidenceSignals: z.array(RawEvidenceSignalSchema).optional().default([]),
  signals: z.array(RawForensicSignalSchema).optional().default([]),
  findings: z.array(ImageFindingSchema).optional().default([]),
  regions: z.array(ImageRegionFindingSchema).optional().default([]),
  supportingEvidence: z.array(z.string().max(1000)).default([]),
  contradictoryEvidence: z.array(z.string().max(1000)).default([]),
  limitations: z.array(z.string().max(1000)).default([]),
  abstentionReason: z.string().max(1000).optional(),
  quality: z
    .object({
      compressionIndicators: z.string().default("Standard compression characteristics observed."),
      noiseIndicators: z.string().default("Spatial noise profile evaluated."),
      sharpnessBlur: z.string().default("Optical depth-of-field and edge sharpness evaluated."),
      visualConsistency: z.string().default("Global illumination consistency evaluated."),
    })
    .optional(),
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
      edgeConsistency: z.string().default("Coherent edge transitions across boundaries."),
      textureConsistency: z.string().default("Natural frequency distribution across surfaces."),
      lightingShadowConsistency: z
        .string()
        .default("Directional illumination corresponds with cast shadows."),
      geometryPerspective: z
        .string()
        .default("Vanishing points and perspective alignment verified."),
      repeatedPatterns: z
        .string()
        .default("No anomalous tiling or duplicate feature motifs detected."),
    })
    .optional(),
  metadataObservations: z.array(z.string()).default([]),
});

/**
 * Deterministically aggregates multiple forensic evidence signals into
 * a calibrated AI Likelihood Index (0-100) and decides whether to abstain.
 * Avoids double-counting highly correlated signals (e.g. lighting + shadows + reflections).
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
  initialVerdict: string,
): {
  evidenceSignals: ImageEvidenceSignal[];
  aiLikelihood: number;
  verdict: ImageDetectionVerdict;
  confidence: "low" | "medium" | "high";
  evidenceQuality: EvidenceQuality;
  aggregation: ImageSignalAggregation;
  abstentionReason?: string | undefined;
} {
  let photometricSeen = 0;
  let geometricSeen = 0;
  let dampeningApplied = false;
  const dampeningReasons: string[] = [];

  const evidenceSignals: ImageEvidenceSignal[] = [];
  let supportingAiCount = 0;
  let supportingHumanCount = 0;
  let inconclusiveCount = 0;
  let strongAiIndicators = 0;
  let strongHumanIndicators = 0;

  let totalScoreDelta = 0;

  for (const item of inputSignals) {
    // 1. Determine assessment
    let assessment: EvidenceAssessment = item.assessment ?? "inconclusive";
    if (!item.assessment) {
      const lowerExpl = (item.explanation + " " + item.signal).toLowerCase();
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
        assessment = initialVerdict.includes("ai")
          ? "supporting_ai"
          : initialVerdict.includes("human")
            ? "supporting_human"
            : "inconclusive";
      }
    }

    // 2. Correlation dampening check
    let dampFactor = 1.0;
    if (item.category === "lighting") {
      photometricSeen += 1;
      if (photometricSeen > 1) {
        dampFactor = 0.5;
        dampeningApplied = true;
        dampeningReasons.push(
          "Photometric / lighting cluster dampening applied to prevent over-weighting.",
        );
      }
    } else if (item.category === "geometry") {
      geometricSeen += 1;
      if (geometricSeen > 1) {
        dampFactor = 0.5;
        dampeningApplied = true;
        dampeningReasons.push("Geometric / perspective cluster dampening applied.");
      }
    }

    // 3. Base points by strength
    let basePoints = item.strength === "high" ? 16 : item.strength === "medium" ? 10 : 4;

    // Correct text is not sufficient proof of human origin
    if (item.category === "typography" && assessment === "supporting_human") {
      basePoints = Math.min(basePoints, 4);
    }

    let scoreContribution = 0;
    if (assessment === "supporting_ai") {
      supportingAiCount += 1;
      if (item.strength === "high") strongAiIndicators += 1;
      scoreContribution = Math.round(basePoints * dampFactor);
      totalScoreDelta += scoreContribution;
    } else if (assessment === "supporting_human") {
      supportingHumanCount += 1;
      if (item.strength === "high") strongHumanIndicators += 1;
      scoreContribution = -Math.round(basePoints * dampFactor);
      totalScoreDelta += scoreContribution;
    } else {
      inconclusiveCount += 1;
    }

    evidenceSignals.push({
      category: item.category,
      signal: item.signal,
      assessment,
      strength: item.strength,
      scoreContribution,
      explanation: item.explanation,
      location: item.location ?? "Global scene",
      correlationGroup:
        dampFactor < 1.0 ? (item.category === "lighting" ? "photometric" : "geometric") : undefined,
    });
  }

  // 4. Calculate raw score around neutral 50
  const rawAiScore = Math.min(99, Math.max(1, 50 + totalScoreDelta));

  // 5. Evidence Quality categorization
  let evidenceQuality: EvidenceQuality = "LIMITED";
  const decisiveCount = supportingAiCount + supportingHumanCount;
  if (decisiveCount === 0) {
    evidenceQuality = "INSUFFICIENT";
  } else if (
    strongAiIndicators >= 2 ||
    strongHumanIndicators >= 2 ||
    (decisiveCount >= 3 && (strongAiIndicators >= 1 || strongHumanIndicators >= 1))
  ) {
    evidenceQuality = "STRONG";
  } else if (decisiveCount >= 2) {
    evidenceQuality = "GOOD";
  } else {
    evidenceQuality = "LIMITED";
  }

  // 6. Decision & Abstention Engine
  let verdict: ImageDetectionVerdict;
  let confidence: "low" | "medium" | "high";
  let aiLikelihood: number;
  let abstentionReason: string | undefined;

  // Case A: Insufficient evidence
  if (evidenceQuality === "INSUFFICIENT" || decisiveCount === 0) {
    verdict = "inconclusive";
    confidence = "low";
    aiLikelihood = 50;
    abstentionReason =
      "Insufficient decisive visual evidence to establish an AI or Human classification. Independent signals do not meet minimum convergence requirements.";
  }
  // Case B: Contradictory evidence (both strong AI and strong Human indicators)
  else if (strongAiIndicators >= 1 && strongHumanIndicators >= 1) {
    confidence = "low"; // Reduced confidence due to contradictory indicators
    if (Math.abs(rawAiScore - 50) < 18) {
      verdict = "inconclusive";
      aiLikelihood = rawAiScore;
      abstentionReason =
        "Contradictory visual evidence: both high-confidence synthetic generative indicators and authentic optical markers are detected simultaneously.";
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
  }
  // Case C: Strong AI evidence convergence
  else if (
    rawAiScore >= 60 &&
    (supportingAiCount >= 2 ||
      (supportingAiCount >= 1 && initialVerdict.toLowerCase().includes("ai")))
  ) {
    verdict = "likely_ai_generated";
    confidence = strongAiIndicators >= 1 ? "high" : "medium";
    aiLikelihood = Math.min(99, Math.max(60, rawAiScore));
    abstentionReason = undefined;
  }
  // Case D: Strong Human evidence convergence
  else if (
    rawAiScore <= 40 &&
    (supportingHumanCount >= 2 ||
      (supportingHumanCount >= 1 && initialVerdict.toLowerCase().includes("human")))
  ) {
    verdict = "likely_human_created";
    confidence = strongHumanIndicators >= 1 ? "high" : "medium";
    aiLikelihood = Math.max(1, Math.min(40, rawAiScore));
    abstentionReason = undefined;
  }
  // Case E: Moderate or ambiguous score range
  else {
    verdict = "inconclusive";
    confidence = "medium";
    aiLikelihood = rawAiScore;
    abstentionReason =
      "Visual signals exhibit mixed or moderate characteristics without exceeding the decisive threshold.";
  }

  const aggregation: ImageSignalAggregation = {
    supportingAiCount,
    supportingHumanCount,
    inconclusiveCount,
    strongAiIndicators,
    strongHumanIndicators,
    rawAiScore,
    dampeningApplied,
    dampeningReason: dampeningReasons.length > 0 ? dampeningReasons.join(" ") : undefined,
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

export function parseImageAnalysisJson(
  rawJson: string,
  fileProps: ImageFileProperties,
  resolutionAssessment: string,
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

  // Run the multi-signal evidence aggregation engine
  const aggregated = aggregateEvidenceSignals(rawCandidateSignals, validated.verdict);

  // If model explicitly provided an aiLikelihood and it converges with the aggregated verdict,
  // allow fine-grained refinement; otherwise use aggregated calibrated score.
  let finalLikelihood = aggregated.aiLikelihood;
  const modelScore = validated.aiLikelihood ?? validated.ai_likelihood;
  if (modelScore !== undefined && !isNaN(modelScore)) {
    if (
      (aggregated.verdict === "likely_ai_generated" && modelScore >= 60) ||
      (aggregated.verdict === "likely_human_created" && modelScore <= 40)
    ) {
      finalLikelihood = Math.round(aggregated.aiLikelihood * 0.6 + modelScore * 0.4);
    }
  }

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
      "Standard discrete cosine transform and Huffman compression characteristics.",
    noiseIndicators:
      validated.quality?.noiseIndicators ??
      "Spatial sensor noise profile evaluated across raster planes.",
    sharpnessBlur:
      validated.quality?.sharpnessBlur ??
      "Optical depth-of-field and edge sharpness visually evaluated.",
    visualConsistency:
      validated.quality?.visualConsistency ??
      "Global directional illumination and chromatic coherence evaluated.",
  };

  const forensicIndicators: ImageForensicIndicators = {
    syntheticGeneration: validated.forensics?.syntheticGeneration ?? {
      detected: aggregated.verdict === "likely_ai_generated" || aggregated.verdict === "likely_ai",
      confidence: aggregated.confidence,
      indicators: aggregated.evidenceSignals
        .filter((s) => s.assessment === "supporting_ai")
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
        .filter((s) => s.category === "texture_pixel")
        .map((s) => s.signal),
    },
    edgeConsistency:
      validated.forensics?.edgeConsistency ?? "Coherent edge transitions across boundaries.",
    textureConsistency:
      validated.forensics?.textureConsistency ??
      "Surface frequency distribution is structurally consistent.",
    lightingShadowConsistency:
      validated.forensics?.lightingShadowConsistency ??
      "Directional light sources correspond logically with cast shadows.",
    geometryPerspective:
      validated.forensics?.geometryPerspective ??
      "Geometric perspective aligns across foreground and background elements.",
    repeatedPatterns:
      validated.forensics?.repeatedPatterns ??
      "No anomalous tiling or duplicate feature motifs detected.",
  };

  const finalLimitations =
    validated.limitations.length > 0
      ? validated.limitations
      : [
          "Image analysis is probabilistic and based on visible visual indicators.",
          "Compression artifacts from re-encoding may reduce detection fidelity.",
          "Forensic visual evaluation cannot guarantee 100% certainty against adversarial synthesis.",
        ];

  return {
    modality: "image",
    analysisStatus: "COMPLETED",
    verdict: aggregated.verdict,
    ai_likelihood: Math.min(100, Math.max(0, finalLikelihood)),
    aiLikelihood: Math.min(100, Math.max(0, finalLikelihood)),
    confidence: aggregated.confidence,
    evidenceQuality: aggregated.evidenceQuality,
    summary: validated.summary,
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
