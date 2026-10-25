// Shared, browser-safe types and rules for Image Analysis.
import type { Verdict, Direction, Assessment } from "./analysis";

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const ALLOWED_IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export type AnalysisStatus =
  | "COMPLETED"
  | "FAILED_VALIDATION"
  | "FAILED_UPSTREAM"
  | "FAILED_TIMEOUT"
  | "FAILED_UNSUPPORTED_INPUT"
  | "FAILED_CORRUPT_IMAGE";

export interface ImageFileProperties {
  filename: string;
  fileSize: number;
  mimeType: string;
  format: string; // "PNG" | "JPEG" | "WebP"
  width: number;
  height: number;
  aspectRatio: string;
  megapixels: number;
  colorSpace?: string;
  hasAlpha?: boolean;
  isProgressive?: boolean;
  hasExif?: boolean;
  orientation?: number | null;
  channels?: number;
  depth?: string;
  sha256Hash?: string;
}

export interface ImageQualityMetrics {
  resolutionAssessment: string;
  compressionIndicators: string;
  noiseIndicators: string;
  sharpnessBlur: string;
  visualConsistency: string;
}

export interface ImageStructuralMetrics {
  compressionCharacteristics: string;
  metadataPresence: string;
  exifPresence: string;
  orientationLabel: string;
  encodingCharacteristics: string;
  decompressionBombCheck?: string;
  channelStats?:
    | {
        r: { mean: number; stdev: number };
        g: { mean: number; stdev: number };
        b: { mean: number; stdev: number };
      }
    | undefined;
  entropy?: number | undefined;
  noiseEstimate?: string | undefined;
  perceptualHash?: string | undefined;
  frequencyDomainIndicators: string;
  localConsistencyIndicators: string;
}

export interface ImageForensicIndicators {
  syntheticGeneration: {
    detected: boolean;
    confidence: "low" | "medium" | "high";
    indicators: string[];
  };
  manipulation: {
    detected: boolean;
    confidence: "low" | "medium" | "high";
    indicators: string[];
  };
  artifacts: {
    detected: boolean;
    indicators: string[];
  };
  edgeConsistency: string;
  textureConsistency: string;
  lightingShadowConsistency: string;
  geometryPerspective: string;
  repeatedPatterns: string;
}

export type EvidenceQuality = "INSUFFICIENT" | "LIMITED" | "GOOD" | "STRONG";

export type EvidenceAssessment = "supporting_ai" | "supporting_human" | "inconclusive";
export type SignalStrength = "low" | "medium" | "high";

export type SignalCategory =
  | "texture_pixel"
  | "geometry"
  | "lighting"
  | "anatomy"
  | "typography"
  | "scene_semantics"
  | "provenance_metadata"
  | "general";

export interface ImageEvidenceSignal {
  category: SignalCategory;
  signal: string;
  assessment: EvidenceAssessment;
  strength: SignalStrength;
  scoreContribution: number;
  explanation: string;
  location?: string | null | undefined;
  correlationGroup?: string | undefined;
}

export type ImageDetectionVerdict =
  | "likely_ai_generated"
  | "likely_human_created"
  | "inconclusive"
  | "likely_ai" // legacy support
  | "likely_human" // legacy support
  | "mixed"; // legacy support

export interface ImageForensicSignal {
  category:
    | "geometry"
    | "lighting"
    | "texture"
    | "artifacts"
    | "typography"
    | "anatomy"
    | "physics"
    | "general";
  title: string;
  observation: string;
  location?: string;
  severity: "LOW" | "MEDIUM" | "HIGH";
  confidence: "LOW" | "MEDIUM" | "HIGH";
}

export const IMAGE_VERDICT_LABELS: Record<string, string> = {
  likely_ai_generated: "Likely AI-generated",
  likely_human_created: "Likely human-created",
  likely_ai: "Likely AI-generated",
  likely_human: "Likely human-created",
  mixed: "Mixed AI & Human Elements",
  inconclusive: "Inconclusive",
};

export interface ImageFinding {
  title: string;
  category: "geometry" | "lighting" | "texture" | "artifacts" | "semantics" | "general";
  significance: "high" | "medium" | "low";
  detail: string;
}

export interface ImageRegionFinding {
  region: string;
  assessment: Assessment;
  detail: string;
}

export interface ImageValidationSummary {
  signatureVerified: boolean;
  mimeMatchesHeader: boolean;
  extensionMatchesMime: boolean;
  dimensionBoundsPassed: boolean;
  decompressionGuardsPassed: boolean;
  fileTailIntact: boolean;
  sanitizedFilename: string;
}

export interface ImageSignalAggregation {
  supportingAiCount: number;
  supportingHumanCount: number;
  inconclusiveCount: number;
  strongAiIndicators: number;
  strongHumanIndicators: number;
  rawAiScore: number;
  dampeningApplied: boolean;
  dampeningReason?: string | undefined;
}

export interface ImageAnalysisResult {
  modality: "image";
  analysisStatus: AnalysisStatus;
  verdict: ImageDetectionVerdict;
  ai_likelihood: number; // 0 - 100 ("AI likelihood index")
  aiLikelihood?: number | undefined; // V2 camelCase alias
  confidence: "low" | "medium" | "high";
  evidenceQuality: EvidenceQuality;
  summary: string;
  fileProperties: ImageFileProperties;
  qualityMetrics: ImageQualityMetrics;
  structuralMetrics?: ImageStructuralMetrics | undefined;
  forensicIndicators: ImageForensicIndicators;
  signals: ImageForensicSignal[];
  evidenceSignals?: ImageEvidenceSignal[] | undefined;
  signalAggregation?: ImageSignalAggregation | undefined;
  abstentionReason?: string | undefined;
  validationSummary?: ImageValidationSummary | undefined;
  findings: ImageFinding[];
  regions: ImageRegionFinding[];
  supportingEvidence: string[];
  contradictoryEvidence: string[];
  metadataObservations: string[];
  limitations: string[];
  timings?: {
    validationMs?: number;
    normalizationMs?: number;
    uploadMs?: number;
    inferenceMs?: number;
    persistenceMs?: number;
    totalMs?: number;
  };
  storage?: {
    assetId?: string;
    storageKey?: string;
    isPrivate: boolean;
  };
}

export function calculateAspectRatio(width: number, height: number): string {
  if (!width || !height) return "Unknown";
  function gcd(a: number, b: number): number {
    return b === 0 ? a : gcd(b, a % b);
  }
  const divisor = gcd(width, height);
  const ratioW = width / divisor;
  const ratioH = height / divisor;

  // Approximate standard ratios if numbers are large
  const decimal = width / height;
  if (Math.abs(decimal - 1.0) < 0.03) return "1:1 (Square)";
  if (Math.abs(decimal - 1.333) < 0.03) return "4:3 (Standard)";
  if (Math.abs(decimal - 1.777) < 0.03) return "16:9 (Widescreen)";
  if (Math.abs(decimal - 1.5) < 0.03) return "3:2 (Classic 35mm)";
  if (Math.abs(decimal - 0.75) < 0.03) return "3:4 (Portrait)";
  if (Math.abs(decimal - 0.5625) < 0.03) return "9:16 (Vertical)";

  if (ratioW <= 20 && ratioH <= 20) {
    return `${ratioW}:${ratioH}`;
  }
  return `${decimal.toFixed(2)}:1`;
}

export function calculateMegapixels(width: number, height: number): number {
  if (!width || !height) return 0;
  return Number(((width * height) / 1_000_000).toFixed(2));
}

export function assessResolution(width: number, height: number): string {
  const pixels = width * height;
  if (pixels < 250_000) return "Low Resolution (<0.25 MP)";
  if (pixels < 1_000_000) return "Standard Definition (~1 MP)";
  if (pixels < 3_000_000) return "High Definition (1080p equivalent)";
  if (pixels < 8_500_000) return "Very High Resolution (4K equivalent)";
  return "Ultra High Resolution (>8 MP)";
}

export function validateImageClient(file: File): string | null {
  if (!file) return "Please select an image file to analyze.";
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(file.type as AllowedImageMimeType)) {
    return "Unsupported file type. Accepted formats: JPG, PNG, or WebP.";
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return `Image exceeds the 10 MB limit (${(file.size / 1024 / 1024).toFixed(1)} MB).`;
  }
  if (file.size <= 0) {
    return "The selected image is empty (0 bytes).";
  }
  return null;
}
