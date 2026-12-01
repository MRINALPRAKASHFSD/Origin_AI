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

  it("generates genuine PDF bytes with correct MIME type, filename, and preserves all 40 controls & 14 failure scenarios", async () => {
    const scanInput = {
      id: "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
      created_at: "2026-12-02T07:00:00.000Z",
      model: "AI Analysis Service",
      input_text: JSON.stringify(fullImageResult.fileProperties),
      result: fullImageResult,
    };

    const generated = await buildPdfReport(scanInput);
    expect(generated.mimeType).toBe("application/pdf");
    expect(generated.filename).toBe("origin-verification-report-9b1deb4d.pdf");
    expect(generated.bytes.byteLength).toBeGreaterThan(5000);

    // Confirm genuine %PDF- header
    const header = Buffer.from(generated.bytes.slice(0, 5)).toString("ascii");
    expect(header).toBe("%PDF-");

    const extracted = await extractPdfTextFromBytes(generated.bytes);
    expect(extracted.pageCount).toBeGreaterThanOrEqual(4);

    // Page numbers and scan ID present on pages
    expect(extracted.pageTexts[0]).toContain(`Page 1 of ${extracted.pageCount}`);
    expect(extracted.pageTexts[extracted.pageCount - 1]).toContain(
      `Page ${extracted.pageCount} of ${extracted.pageCount}`,
    );

    // Normalization preserves whitespace across wrapped lines; compact strips hard-wrapped token breaks
    const normalizedText = extracted.fullText.replace(/\s+/g, " ");
    const compactText = extracted.fullText.replace(/\s+/g, "");

    // Branding, title, filename, score semantics, NOT MEASURED markers
    expect(normalizedText).toContain("ORIGIN AI");
    expect(normalizedText).toContain("Image Forensic Verification & Security Audit Report");
    expect(normalizedText).toContain("9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d");
    expect(normalizedText).toContain("Uncalibrated heuristic index");
    expect(normalizedText).toContain("NOT MEASURED");
    expect(normalizedText).toContain("PENDING_LABELED_DATASET");

    // Verify all 40 controls: ID, category, requirement, testPerformed, expectedResult, actualResult, evidenceRef, and status
    for (const sc of VERIFIED_IMAGE_SECURITY_CONTROLS) {
      expect(compactText).toContain(sc.id);
      expect(compactText).toContain(sc.category.replace(/\s+/g, ""));
      expect(compactText).toContain(sc.requirement.replace(/\s+/g, ""));
      expect(compactText).toContain(sc.testPerformed.replace(/\s+/g, ""));
      expect(compactText).toContain(sc.expectedResult.replace(/\s+/g, ""));
      expect(compactText).toContain(sc.actualResult.replace(/\s+/g, ""));
      expect(compactText).toContain(sc.evidenceRef.replace(/\s+/g, ""));
      expect(compactText).toContain(sc.status.replace(/_/g, ""));
    }

    // Verify all 14 negative testing scenarios: scenario, expectedBehavior, actualBehavior, userFacingBehavior, securityImpact, status
    for (const fb of VERIFIED_IMAGE_FAILURE_BOUNDARIES) {
      expect(compactText).toContain(fb.scenario.replace(/\s+/g, ""));
      expect(compactText).toContain(fb.expectedBehavior.replace(/\s+/g, ""));
      expect(compactText).toContain(fb.actualBehavior.replace(/\s+/g, ""));
      expect(compactText).toContain(fb.userFacingBehavior.replace(/\s+/g, ""));
      expect(compactText).toContain(fb.securityImpact.replace(/\s+/g, ""));
      expect(compactText).toContain(fb.status);
    }

    // Verify Markdown export remains operational alongside PDF export
    const md = buildMarkdownReport(scanInput);
    expect(md).toContain("## 14. Security Verification Matrix");
    expect(md).toContain("`SEC-IMG-01`");
    expect(md).toContain("`INT-IMG-06`");
  });

  it("handles missing optional image fields safely without throwing", async () => {
    const minimalResult: ImageAnalysisResult = {
      modality: "image",
      analysisStatus: "COMPLETED",
      evidenceQuality: "INSUFFICIENT",
      verdict: "inconclusive",
      ai_likelihood: 50,
      confidence: "low",
      summary: "Insufficient visual markers to determine authorship.",
      fileProperties: {
        filename: "minimal.jpg",
        mimeType: "image/jpeg",
        fileSize: 2048,
        format: "JPEG",
        width: 120,
        height: 120,
        aspectRatio: "1:1",
        megapixels: 0.01,
        hasAlpha: false,
        hasExif: false,
      },
      qualityMetrics: {
        resolutionAssessment: "Low Resolution (0.01 MP)",
        compressionIndicators: "JPEG",
        noiseIndicators: "Not measured",
        sharpnessBlur: "Not measured",
        visualConsistency: "Insufficient data",
      },
      forensicIndicators: {
        syntheticGeneration: { detected: false, confidence: "low", indicators: [] },
        manipulation: { detected: false, confidence: "low", indicators: [] },
        artifacts: { detected: false, indicators: [] },
        edgeConsistency: "Not measured",
        textureConsistency: "Not measured",
        lightingShadowConsistency: "Not measured",
        geometryPerspective: "Not measured",
        repeatedPatterns: "None",
      },
      signals: [],
      findings: [],
      regions: [],
      supportingEvidence: [],
      contradictoryEvidence: [],
      metadataObservations: [],
      limitations: [],
    };

    const generated = await buildPdfReport({
      id: "12345678-1234-4123-8123-1234567890ab",
      created_at: "2026-12-02T07:05:00.000Z",
      model: "AI Analysis Service",
      input_text: "{}",
      result: minimalResult,
    });

    expect(generated.mimeType).toBe("application/pdf");
    expect(Buffer.from(generated.bytes.slice(0, 5)).toString("ascii")).toBe("%PDF-");
    const doc = await PDFDocument.load(generated.bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(3);
  });

  it("also exports valid PDF reports for text scans", async () => {
    const textResult: AnalysisResult = {
      ai_likelihood: 24,
      confidence: "medium",
      verdict: "likely_human",
      summary: "Varied sentence structure and personal lexical choices.",
      signals: [
        {
          name: "Burstiness",
          direction: "human",
          explanation: "Sentence length variance matches human drafting.",
        },
      ],
      segments: [
        {
          text: "Sample sentence.",
          assessment: "human",
          reason: "Natural phrasing.",
        },
      ],
      limitations: ["Short text sample."],
    };

    const generated = await buildPdfReport({
      id: "abcdef12-3456-4789-abcd-1234567890ef",
      created_at: "2026-12-02T07:10:00.000Z",
      model: "AI Analysis Service",
      input_text: "Sample sentence.",
      result: textResult,
    });

    expect(generated.mimeType).toBe("application/pdf");
    expect(generated.filename).toBe("origin-verification-report-abcdef12.pdf");
    expect(Buffer.from(generated.bytes.slice(0, 5)).toString("ascii")).toBe("%PDF-");
  });
});
