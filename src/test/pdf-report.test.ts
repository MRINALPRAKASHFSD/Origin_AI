import zlib from "node:zlib";
import { PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  VERIFIED_IMAGE_FAILURE_BOUNDARIES,
  VERIFIED_IMAGE_SECURITY_CONTROLS,
} from "@/lib/image-verification-report";
import { buildMarkdownReport, buildPdfReport } from "@/lib/report";
import type { ImageAnalysisResult } from "@/lib/image-analysis";
import type { AnalysisResult } from "@/lib/analysis";

/**
 * Extracts literal PDF text strings `( ... )` from decompressed PDF page content streams
 * so tests verify actual rendered PDF page text rather than source arrays.
 */
async function extractPdfTextFromBytes(pdfBytes: Uint8Array): Promise<{
  pageCount: number;
  fullText: string;
  pageTexts: string[];
}> {
  const doc = await PDFDocument.load(pdfBytes);
  const pages = doc.getPages();
  const pageTexts: string[] = [];

  for (const page of pages) {
    const { Contents } = page.node.normalizedEntries();
    const refs = Array.isArray(Contents)
      ? Contents
      : Contents && "asArray" in Contents
        ? (Contents as { asArray(): unknown[] }).asArray()
        : [Contents];

    let streamStr = "";
    for (const ref of refs) {
      const obj = doc.context.lookup(ref as never);
      if (obj instanceof PDFRawStream) {
        const raw = obj.contents;
        const filter = obj.dict.get(PDFName.of("Filter"));
        const decoded =
          filter && String(filter).includes("FlateDecode")
            ? zlib.inflateSync(Buffer.from(raw))
            : Buffer.from(raw);
        streamStr += decoded.toString("latin1") + "\n";
      }
    }

    // Collect rendered PDF string operands (`Tj` / `TJ` hex/literal tokens)
    const tokens: string[] = [];
    const hexRegex = /<([0-9A-Fa-f]+)>\s*Tj/g;
    let m: RegExpExecArray | null;
    while ((m = hexRegex.exec(streamStr)) !== null) {
      tokens.push(Buffer.from(m[1]!, "hex").toString("latin1"));
    }
    const litRegex = /\(([^()]*)\)\s*Tj/g;
    while ((m = litRegex.exec(streamStr)) !== null) {
      tokens.push(m[1]!.replace(/\\([()\\])/g, "$1"));
    }
    pageTexts.push(tokens.join(" "));
  }

  return {
    pageCount: pages.length,
    fullText: pageTexts.join("\n"),
    pageTexts,
  };
}

describe("PDF Verification Report Exporter", () => {
  const fullImageResult: ImageAnalysisResult = {
    modality: "image",
    analysisStatus: "COMPLETED",
    verdict: "likely_ai_generated",
    ai_likelihood: 84,
    confidence: "high",
    evidenceQuality: "STRONG",
    summary:
      "Synthetic lighting discrepancies, uniform background entropy (μ=42, σ=6.1), and inconsistent reflections across subjects.",
    fileProperties: {
      filename: "poster—audit_check (final) ✓.png",
      mimeType: "image/png",
      fileSize: 1989941,
      format: "PNG",
      width: 1024,
      height: 1536,
      aspectRatio: "2:3",
      megapixels: 1.57,
      channels: 4,
      depth: "uchar",
      colorSpace: "srgb",
      colorProfile: "srgb (untagged/default)",
      hasAlpha: true,
      hasMeaningfulTransparency: false,
      transparentPixelRatio: 0,
      hasExif: false,
      isProgressive: false,
      sha256Hash: "a1b2c3d4e5f60708091011121314151617181920212223242526272829303132",
    },
    contentModality: {
      detectedClass: "mixed_media",
      confidence: "medium",
      indicators: ["Rich gradient palette + graphic overlay bands"],
      rationale: "Poster mixes photographic subjects with graphic typography.",
    },
    qualityMetrics: {
      resolutionAssessment: "High Resolution (1.57 MP)",
      compressionIndicators: "PNG Deflate filtered raster",
      noiseIndicators: "Spatial 3x3 Laplacian sigma=68.2 — edge energy only",
      sharpnessBlur: "Sharp graphic edges",
      visualConsistency: "Cross-lighting contradiction on glasses vs backdrop.",
    },
    structuralMetrics: {
      compressionCharacteristics: "PNG Deflate",
      metadataPresence: "No embedded auxiliary metadata",
      exifPresence: "No embedded EXIF header",
      orientationLabel: "Standard top-left orientation",
      encodingCharacteristics: "sRGB 4ch",
      decompressionBombCheck: "Passed (40 MP guard)",
      channelStats: {
        r: { mean: 40.2, stdev: 64.1, entropy: 5.81 },
        g: { mean: 55.4, stdev: 61.9, entropy: 6.72 },
        b: { mean: 78.3, stdev: 66.5, entropy: 7.21 },
      },
      entropy: 6.91,
      laplacianVariance: 4651.2,
      edgeDensity: 0.214,
      axisAlignedEdgeRatio: 0.321,
      flatBlockRatio: 0.151,
      quantizedColorCount: 1070,
      perceptualHash: "2f2f4d0d4d170f28",
      noiseEstimate: "Spatial 3x3 Laplacian sigma=68.2 (var=4651.2)",
      frequencyDomainIndicators: "Not measured — 2D-FFT spectral instrumentation not implemented",
      frequencyDomainStatus: "not_measured",
      localConsistencyIndicators: "Luminance Shannon entropy 6.91 bits/px; 15.1% flat blocks",
    },
    evidenceSignals: [
      {
        category: "lighting",
        signal: "Specular highlight mismatch",
        assessment: "supporting_ai",
        strength: "high",
        scoreContribution: 16,
        explanation: "Left light source contradicts shadow direction beneath stage.",
        location: "Center foreground",
        applicability: "applicable",
      },
      {
        category: "anatomy",
        signal: "Merged finger digits",
        assessment: "supporting_ai",
        strength: "high",
        scoreContribution: 16,
        explanation: "Fused fourth/fifth digits on foreground figure.",
        location: "Lower left silhouette",
        applicability: "applicable",
      },
    ],
    signalAggregation: {
      supportingAiCount: 2,
      supportingHumanCount: 0,
      inconclusiveCount: 0,
      strongAiIndicators: 2,
      strongHumanIndicators: 0,
      rawAiScore: 82,
      dampeningApplied: false,
      applicableSignalCount: 2,
      ignoredInapplicableCount: 0,
      confidenceBasis: "Multi-group analytical convergence across lighting and anatomy.",
    },
    forensicIndicators: {
      syntheticGeneration: {
        detected: true,
        confidence: "high",
        indicators: ["Anatomical digit fusion", "Contradictory key light"],
      },
      manipulation: { detected: false, confidence: "low", indicators: [] },
      artifacts: { detected: true, indicators: ["Micro-texture smoothing"] },
      edgeConsistency: "Variable foreground/graphic edge transitions",
      textureConsistency: "Synthetic smoothness in skin highlights",
      lightingShadowConsistency: "Contradictory rim lighting",
      geometryPerspective: "Minor vanishing line divergence",
      repeatedPatterns: "None isolated",
    },
    signals: [],
    findings: [],
    regions: [
      {
        region: "Foreground Stage",
        assessment: "ai",
        detail: "Inconsistent directional fill relative to banner glow.",
      },
    ],
    supportingEvidence: ["Dual high-strength convergence across photometric and anatomy groups."],
    contradictoryEvidence: [],
    metadataObservations: ["EXIF stripped or omitted on PNG export."],
    limitations: ["Heuristic assessment is uncalibrated."],
  };

