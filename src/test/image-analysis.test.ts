import { describe, it, expect } from "vitest";
import {
  calculateAspectRatio,
  calculateMegapixels,
  assessResolution,
  validateImageClient,
  type ImageAnalysisResult,
  type ImageFileProperties,
} from "@/lib/image-analysis";
import { parseImageAnalysisJson } from "@/lib/image-analysis.validation";
import {
  buildImageVerificationReportData,
  buildImageMarkdownVerificationReport,
  VERIFIED_IMAGE_SECURITY_CONTROLS,
  VERIFIED_IMAGE_FAILURE_BOUNDARIES,
  IMAGE_LIFECYCLE_STAGES,
} from "@/lib/image-verification-report";
import sharp from "sharp";
import {
  inspectAndNormalizeImage,
  ImageValidationError,
  CorruptImageError,
  UnsupportedImageInputError,
} from "@/lib/image-normalization";

describe("image-analysis core suite", () => {
  const mockFileProps: ImageFileProperties = {
    filename: "test-scan.png",
    fileSize: 102400,
    mimeType: "image/png",
    format: "PNG",
    width: 1024,
    height: 1024,
    aspectRatio: "1:1 (Square)",
    megapixels: 1.05,
  };

  describe("geometric & metric helpers", () => {
    it("computes accurate aspect ratios for standard and non-standard dimensions", () => {
      expect(calculateAspectRatio(1000, 1000)).toBe("1:1 (Square)");
      expect(calculateAspectRatio(1920, 1080)).toBe("16:9 (Widescreen)");
      expect(calculateAspectRatio(800, 600)).toBe("4:3 (Standard)");
      expect(calculateAspectRatio(3000, 2000)).toBe("3:2 (Classic 35mm)");
      expect(calculateAspectRatio(600, 800)).toBe("3:4 (Portrait)");
      expect(calculateAspectRatio(1080, 1920)).toBe("9:16 (Vertical)");
      expect(calculateAspectRatio(0, 0)).toBe("Unknown");
    });

    it("computes megapixels accurately", () => {
      expect(calculateMegapixels(1920, 1080)).toBe(2.07);
      expect(calculateMegapixels(3840, 2160)).toBe(8.29);
      expect(calculateMegapixels(400, 400)).toBe(0.16);
      expect(calculateMegapixels(0, 0)).toBe(0);
    });

    it("categorizes resolution tiers correctly", () => {
      expect(assessResolution(200, 200)).toContain("Low Resolution");
      expect(assessResolution(800, 600)).toContain("Standard Definition");
      expect(assessResolution(1920, 1080)).toContain("High Definition");
      expect(assessResolution(3840, 2160)).toContain("Very High Resolution");
      expect(assessResolution(6000, 4000)).toContain("Ultra High Resolution");
    });
  });

  describe("client-side validation helper", () => {
    it("rejects missing files", () => {
      expect(validateImageClient(null as unknown as File)).toContain("select an image file");
    });

    it("rejects unsupported MIME types", () => {
      const gif = new File(["dummy"], "photo.gif", { type: "image/gif" });
      expect(validateImageClient(gif)).toContain("Unsupported file type");

      const pdf = new File(["dummy"], "doc.pdf", { type: "application/pdf" });
      expect(validateImageClient(pdf)).toContain("Unsupported file type");
    });

    it("rejects oversized images (>10 MB)", () => {
      const big = new File(["x".repeat(10 * 1024 * 1024 + 10)], "large.png", {
        type: "image/png",
      });
      Object.defineProperty(big, "size", { value: 11 * 1024 * 1024 });
      expect(validateImageClient(big)).toContain("exceeds the 10 MB limit");
    });

    it("rejects 0-byte images", () => {
      const zero = new File([], "zero.jpg", { type: "image/jpeg" });
      expect(validateImageClient(zero)).toContain("empty (0 bytes)");
    });

    it("accepts valid image formats", () => {
      const validPng = new File(["sample"], "valid.png", { type: "image/png" });
      Object.defineProperty(validPng, "size", { value: 500_000 });
      expect(validateImageClient(validPng)).toBeNull();

      const validJpg = new File(["sample"], "valid.jpg", { type: "image/jpeg" });
      Object.defineProperty(validJpg, "size", { value: 800_000 });
      expect(validateImageClient(validJpg)).toBeNull();

      const validWebp = new File(["sample"], "valid.webp", { type: "image/webp" });
      Object.defineProperty(validWebp, "size", { value: 300_000 });
      expect(validateImageClient(validWebp)).toBeNull();
    });
  });

  describe("server-side image inspection & normalization", () => {
    it("inspects valid PNG, extracts channel statistics and entropy", async () => {
      const pngBuffer = await sharp({
        create: {
          width: 120,
          height: 80,
          channels: 3,
          background: { r: 180, g: 90, b: 45 },
        },
      })
        .png()
        .toBuffer();

      const result = await inspectAndNormalizeImage({
        imageBytes: new Uint8Array(pngBuffer),
        claimedMimeType: "image/png",
        filename: "test-card.png",
      });

      expect(result.originalProperties.width).toBe(120);
      expect(result.originalProperties.height).toBe(80);
      expect(result.originalProperties.format).toBe("PNG");
      expect(result.originalProperties.colorSpace).toBe("srgb");
      expect(result.normalizedMimeType).toBe("image/png");
      expect(result.normalizedBytes.length).toBeGreaterThan(0);
      expect(result.structuralMetrics.channelStats).toBeDefined();
      expect(result.structuralMetrics.channelStats?.r.mean).toBe(180);
      expect(result.structuralMetrics.channelStats?.g.mean).toBe(90);
      expect(result.structuralMetrics.channelStats?.b.mean).toBe(45);
      expect(result.structuralMetrics.entropy).toBeDefined();
    });

    it("bounds oversized image dimensions inside 2048px while preserving original metadata", async () => {
      const bigBuffer = await sharp({
        create: {
          width: 2400,
          height: 1600,
          channels: 3,
          background: { r: 50, g: 100, b: 150 },
        },
      })
        .jpeg({ quality: 80 })
        .toBuffer();

      const result = await inspectAndNormalizeImage({
        imageBytes: new Uint8Array(bigBuffer),
        claimedMimeType: "image/jpeg",
        filename: "high-res-landscape.jpg",
      });

      // Original properties must reflect real uploaded dimensions
      expect(result.originalProperties.width).toBe(2400);
      expect(result.originalProperties.height).toBe(1600);
      expect(result.originalProperties.megapixels).toBe(3.84);

      // Normalized dimensions must be scaled down inside 2048px
      const normMeta = await sharp(result.normalizedBytes).metadata();
      expect(normMeta.width).toBeLessThanOrEqual(2048);
      expect(normMeta.height).toBeLessThanOrEqual(2048);
      expect(normMeta.width).toBe(2048);
      expect(normMeta.height).toBe(1365);
    });

    it("rejects 0-byte buffer with ImageValidationError", async () => {
      await expect(
        inspectAndNormalizeImage({
          imageBytes: new Uint8Array(0),
          claimedMimeType: "image/png",
          filename: "empty.png",
        }),
      ).rejects.toThrow(ImageValidationError);
    });

    it("rejects corrupt/unparseable buffer with CorruptImageError", async () => {
      const corruptBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x11, 0x22, 0x33]);
      await expect(
        inspectAndNormalizeImage({
          imageBytes: corruptBytes,
          claimedMimeType: "image/png",
          filename: "corrupt.png",
        }),
      ).rejects.toThrow(CorruptImageError);
    });

    it("rejects unsupported format (e.g. GIF) with UnsupportedImageInputError", async () => {
      const gifBuffer = await sharp({
        create: {
          width: 60,
          height: 60,
          channels: 3,
          background: { r: 10, g: 10, b: 10 },
        },
      })
        .gif()
        .toBuffer();

      await expect(
        inspectAndNormalizeImage({
          imageBytes: new Uint8Array(gifBuffer),
          claimedMimeType: "image/gif",
          filename: "unsupported.gif",
        }),
      ).rejects.toThrow(UnsupportedImageInputError);
    });
  });

  describe("Zod parsing and sanitization", () => {
    it("parses valid multi-signal JSON response, bounds likelihood, and enforces uncalibrated semantics", () => {
      const rawJson = JSON.stringify({
        verdict: "likely_ai",
        ai_likelihood: 92,
        confidence: "high",
        summary:
          "High-frequency texture irregularities and oversmoothed skin surfaces indicate generative synthesis.",
        evidenceSignals: [
          {
            category: "texture_pixel",
            signal: "Micro-texture smoothing",
            assessment: "supporting_ai",
            strength: "high",
            explanation: "Unnatural lack of pore structure in facial region.",
            location: "Facial cheek region",
          },
          {
            category: "anatomy",
            signal: "Asymmetric iris catchlights",
            assessment: "supporting_ai",
            strength: "high",
            explanation: "Left and right pupils show incompatible specular geometry.",
            location: "Eyes",
          },
        ],
        forensics: {
          syntheticGeneration: {
            detected: true,
            confidence: "high",
            indicators: ["Diffusion grid anomalies"],
          },
          manipulation: {
            detected: false,
            confidence: "low",
            indicators: [],
          },
          artifacts: {
            detected: true,
            indicators: ["Oversmoothed boundaries"],
          },
          edgeConsistency: "Coherent edge transitions.",
          textureConsistency: "Algorithmic smoothing detected.",
          lightingShadowConsistency: "Consistent directional light.",
          geometryPerspective: "Proper alignment.",
          repeatedPatterns: "None detected.",
        },
        metadataObservations: ["No camera EXIF headers found."],
        limitations: ["Image has been recompressed."],
      });

      const parsed = parseImageAnalysisJson(rawJson, mockFileProps, "High Definition");
      expect(parsed.modality).toBe("image");
      expect(["likely_ai", "likely_ai_generated"]).toContain(parsed.verdict);
      expect(parsed.ai_likelihood).toBeGreaterThanOrEqual(60);
      expect(parsed.ai_likelihood).toBeLessThanOrEqual(95);
      expect(["medium", "high"]).toContain(parsed.confidence);
      expect(parsed.scoreSemantics?.calibrationStatus).toBe("uncalibrated");
      expect(parsed.scoreSemantics?.humanProbabilitySupported).toBe(false);
      expect(parsed.findings.length).toBe(2);
      expect(parsed.forensicIndicators.syntheticGeneration.detected).toBe(true);
    });

    it("handles float likelihood, markdown codeblocks, and abstains on isolated single signals", () => {
      const markdownWrapped =
        "```json\n" +
        JSON.stringify({
          verdict: "likely_human",
          ai_likelihood: 0.12,
          confidence: "medium",
          summary: "Natural camera sensor noise and optical depth-of-field.",
          evidenceSignals: [
            {
              category: "texture_pixel",
              signal: "Natural sensor noise",
              assessment: "supporting_human",
              strength: "medium",
              explanation: "Uniform ISO noise distribution across channels.",
            },
            {
              category: "lighting",
              signal: "Consistent directional falloff",
              assessment: "supporting_human",
              strength: "medium",
              explanation: "Inverse-square light falloff aligns with scene depth.",
            },
          ],
        }) +
        "\n```";

      const parsed = parseImageAnalysisJson(markdownWrapped, mockFileProps, "Standard Definition");
      expect(["likely_human", "likely_human_created"]).toContain(parsed.verdict);
      expect(parsed.ai_likelihood).toBeLessThanOrEqual(40);
      expect(["low", "medium"]).toContain(parsed.confidence);

      // Single isolated finding must abstain rather than forcing a decisive verdict
      const singleSignal = JSON.stringify({
        verdict: "likely_human",
        ai_likelihood: 5,
        confidence: "high",
        summary: "Single isolated cue without multi-group corroboration.",
        findings: [
          {
            title: "Natural sensor noise",
            category: "lighting",
            significance: "medium",
            detail: "Uniform ISO noise distribution.",
          },
        ],
      });
      const abstained = parseImageAnalysisJson(singleSignal, mockFileProps, "Standard Definition");
      expect(abstained.verdict).toBe("inconclusive");
      expect(abstained.confidence).toBe("low");
    });
  });

  describe("Image Verification Report Generator", () => {
    const mockResult: ImageAnalysisResult = {
      analysisStatus: "COMPLETED",
      modality: "image",
      verdict: "likely_ai",
      ai_likelihood: 94,
      confidence: "high",
      evidenceQuality: "STRONG",
      summary:
        "The submitted image exhibits synthetic generative artifacts characteristic of latent diffusion models.",
      fileProperties: {
        filename: "suspect-portrait.png",
        fileSize: 450000,
        mimeType: "image/png",
        format: "PNG",
        width: 1024,
        height: 1024,
        aspectRatio: "1:1 (Square)",
        megapixels: 1.05,
      },
      qualityMetrics: {
        resolutionAssessment: "High Definition (1080p equivalent)",
        compressionIndicators: "Lossless PNG compression.",
        noiseIndicators: "Absence of authentic camera sensor noise.",
        sharpnessBlur: "Artificial focal transitions.",
        visualConsistency: "Global chromatic coherence.",
      },
      forensicIndicators: {
        syntheticGeneration: {
          detected: true,
          confidence: "high",
          indicators: ["Latent diffusion frequency signature"],
        },
        manipulation: {
          detected: false,
          confidence: "low",
          indicators: [],
        },
        artifacts: {
          detected: true,
          indicators: ["Edge melting in hair strands"],
        },
        edgeConsistency: "Hair boundary blending into background.",
        textureConsistency: "Plastic skin texture.",
        lightingShadowConsistency: "Contradictory specular reflections in iris.",
        geometryPerspective: "Proper geometric lines.",
        repeatedPatterns: "No repetitive tiling.",
      },
      signals: [
        {
          category: "lighting",
          title: "Iris Specular Highlight Discrepancy",
          observation: "Catchlights in left and right eyes originate from different angles.",
          location: "Facial iris region",
          severity: "HIGH",
          confidence: "HIGH",
        },
      ],
      findings: [
        {
          title: "Iris Specular Highlight Discrepancy",
          category: "lighting",
          significance: "high",
          detail: "Catchlights in left and right eyes originate from different angles.",
        },
      ],
      regions: [
        {
          region: "Facial Features",
          assessment: "ai",
          detail: "Asymmetric pupil dilation and unnatural skin smoothing.",
        },
      ],
      supportingEvidence: ["Catchlights originate from contradictory angles."],
      contradictoryEvidence: [],
      metadataObservations: ["No camera EXIF metadata present."],
      limitations: [
        "Analysis based on visible visual indicators.",
        "Generative synthesis models evolve rapidly.",
      ],
    };

    const scanData = {
      id: "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
      created_at: "2026-10-24T08:00:00.000Z",
      model: "AI Analysis Service",
      input_text: JSON.stringify(mockResult.fileProperties),
      result: mockResult,
    };

    it("builds complete verification report data with all 40 controls and uncalibrated semantics", () => {
      const data = buildImageVerificationReportData(scanData);
      expect(data.scanId).toBe(scanData.id);
      expect(data.aiLikelihood).toBe(94);
      expect(data.humanLikelihood).toBeNull();
      expect(data.scoreSemantics.calibrationStatus).toBe("uncalibrated");
      expect(data.scoreSemantics.humanProbabilitySupported).toBe(false);
      expect(data.securityControls.length).toBe(VERIFIED_IMAGE_SECURITY_CONTROLS.length);
      expect(data.failureBoundaries.length).toBe(VERIFIED_IMAGE_FAILURE_BOUNDARIES.length);
      expect(data.lifecycleStages.length).toBe(IMAGE_LIFECYCLE_STAGES.length);
      expect(data.summaryScore.scorePercent).toBe(100);
    });

    it("generates markdown report with all 25 sections and zero vendor/model leaks", () => {
      const data = buildImageVerificationReportData(scanData);
      const markdown = buildImageMarkdownVerificationReport(data);

      // Verify all essential sections
      expect(markdown).toContain("1. Executive Summary");
      expect(markdown).toContain("2. Image Evidence Summary");
      expect(markdown).toContain("3. Analysis Verdict");
      expect(markdown).toContain("4. Confidence & Abstention Assessment");
      expect(markdown).toContain("5. Image Properties");
      expect(markdown).toContain("6. Image Structural & Forensic Metrics");
      expect(markdown).toContain("7. Forensic Signal Analysis");
      expect(markdown).toContain("8. Visual Evidence");
      expect(markdown).toContain("9. Region-Level Findings");
      expect(markdown).toContain("10. Manipulation Indicators");
      expect(markdown).toContain("11. Synthetic-Generation Indicators");
      expect(markdown).toContain("12. Consistency Analysis");
      expect(markdown).toContain("13. Metadata Observations");
      expect(markdown).toContain("14. Security Verification Matrix");
      expect(markdown).toContain("15. Ownership Verification");
      expect(markdown).toContain("16. Storage Verification");
      expect(markdown).toContain("17. Input Validation Verification");
      expect(markdown).toContain("18. Authentication & Authorization Verification");
      expect(markdown).toContain("19. Rate Limiting & Quota Verification");
      expect(markdown).toContain("20. Failure Boundaries Verification");
      expect(markdown).toContain("21. Data Integrity Verification");
      expect(markdown).toContain("22. Request Lifecycle Verification");
      expect(markdown).toContain("23. Performance Telemetry");
      expect(markdown).toContain("24. Detection Metrics vs. System Security Verification");
      expect(markdown).toContain("25. Scope & Limitations");
      expect(markdown).toContain("26. Technical & Forensic Disclaimer");

      // Verify ZERO provider / model / secret leakage
      expect(markdown).not.toMatch(/groq/i);
      expect(markdown).not.toMatch(/openai/i);
      expect(markdown).not.toMatch(/qwen/i);
      expect(markdown).not.toMatch(/llama/i);
      expect(markdown).toContain("AI Analysis Service");

      // Verify explicit unmeasured instrumentation labels
      expect(markdown).toContain("Not measured — instrumentation required");

      // Verify technical disclaimer
      expect(markdown).toContain("Important Forensic Notice");

      // Verify all 40 controls (IDs, actualResult, evidenceRef, status) and all 14 failure scenarios
      expect(markdown).toContain(
        "| ID | Category | Security Requirement | Test Performed | Expected Result | Actual Result | Evidence Reference | Status |",
      );
      for (const sc of VERIFIED_IMAGE_SECURITY_CONTROLS) {
        expect(markdown).toContain(`\`${sc.id}\``);
        expect(markdown).toContain(sc.actualResult);
        expect(markdown).toContain(`\`${sc.evidenceRef}\``);
      }
      for (const fb of VERIFIED_IMAGE_FAILURE_BOUNDARIES) {
        expect(markdown).toContain(fb.scenario);
        expect(markdown).toContain(fb.actualBehavior);
        expect(markdown).toContain(fb.userFacingBehavior);
      }
    });
  });

  describe("Deterministic Forensic Evaluation Test Fixtures (Step 14)", () => {
    interface EvaluationFixture {
      name: string;
      expectedCategory: "LIKELY_HUMAN" | "LIKELY_AI" | "INCONCLUSIVE" | "ERROR";
      rawResponseJson?: string;
      rawBytes?: Uint8Array;
      mimeType?: string;
    }

    const evaluationFixtures: EvaluationFixture[] = [
      {
        name: "1. Known human photograph",
        expectedCategory: "LIKELY_HUMAN",
        rawResponseJson: JSON.stringify({
          verdict: "LIKELY_HUMAN",
          aiLikelihood: 12,
          confidence: "HIGH",
          evidenceQuality: "STRONG",
          summary:
            "Authentic CMOS sensor noise, consistent optical depth of field, and natural anatomical features.",
          signals: [
            {
              category: "artifacts",
              title: "Natural sensor noise",
              observation: "Consistent non-repeating ISO sensor noise across shadows.",
              location: "Shadow background",
              severity: "LOW",
              confidence: "HIGH",
            },
          ],
          supportingEvidence: ["Real lens chromatic aberration along high-contrast borders."],
          contradictoryEvidence: [],
          limitations: [],
        }),
      },
      {
        name: "2. Known AI-generated image",
        expectedCategory: "LIKELY_AI",
        rawResponseJson: JSON.stringify({
          verdict: "LIKELY_AI",
          aiLikelihood: 88,
          confidence: "HIGH",
          evidenceQuality: "STRONG",
          summary:
            "Prominent generative diffusion artifacts, impossible physical geometry, and plastic skin smoothing.",
          signals: [
            {
              category: "geometry",
              title: "Morphing structure",
              observation: "Central object boundaries bleed into background texture.",
              location: "Central subject boundary",
              severity: "HIGH",
              confidence: "HIGH",
            },
          ],
          supportingEvidence: ["Absence of natural sensor grain."],
          contradictoryEvidence: [],
          limitations: [],
        }),
      },
      {
        name: "3. AI-generated portrait",
        expectedCategory: "LIKELY_AI",
        rawResponseJson: JSON.stringify({
          verdict: "LIKELY_AI",
          aiLikelihood: 92,
          confidence: "HIGH",
          evidenceQuality: "STRONG",
          summary:
            "Asymmetrical iris catchlights, merged hair strands, and over-smoothed skin pores.",
          signals: [
            {
              category: "anatomy",
              title: "Pupil asymmetry",
              observation: "Irregular non-circular pupil geometry and mismatched catchlights.",
              location: "Eyes",
              severity: "HIGH",
              confidence: "HIGH",
            },
          ],
          supportingEvidence: ["Hair fibers merging into backdrop."],
          contradictoryEvidence: [],
          limitations: [],
        }),
      },
      {
        name: "4. AI-generated artwork",
        expectedCategory: "LIKELY_AI",
        rawResponseJson: JSON.stringify({
          verdict: "LIKELY_AI",
          aiLikelihood: 85,
          confidence: "HIGH",
          evidenceQuality: "GOOD",
          summary:
            "Complex painterly style with chaotic stroke logic, inconsistent vanishing points, and hyper-detailed noise patterns.",
          signals: [
            {
              category: "geometry",
              title: "Impossible non-converging perspective",
              observation: "Architectural lines bend with impossible intersecting geometry.",
              location: "Background structures",
              severity: "HIGH",
              confidence: "HIGH",
            },
          ],
          supportingEvidence: ["Brushstrokes lack physical bristle texture."],
          contradictoryEvidence: [],
          limitations: [],
        }),
      },
      {
        name: "5. AI-generated marketing poster",
        expectedCategory: "LIKELY_AI",
        rawResponseJson: JSON.stringify({
          verdict: "LIKELY_AI",
          aiLikelihood: 78,
          confidence: "HIGH",
          evidenceQuality: "GOOD",
          summary:
            "Central illustration contains hallucinated buttons and impossible hand-to-wireframe handshake despite clear typography.",
          signals: [
            {
              category: "artifacts",
              title: "Hallucinated device layout",
              observation:
                "Calculator keys display nonsensical math operators and repeating digits.",
              location: "Lower-left calculator keypad",
              severity: "HIGH",
              confidence: "HIGH",
            },
          ],
          supportingEvidence: ["Impossible object blending in central hero illustration."],
          contradictoryEvidence: ["Header text is legible."],
          limitations: ["Composite contains vector typography overlay."],
        }),
      },
      {
        name: "6. Real marketing poster",
        expectedCategory: "LIKELY_HUMAN",
        rawResponseJson: JSON.stringify({
          verdict: "LIKELY_HUMAN",
          aiLikelihood: 5,
          confidence: "HIGH",
          evidenceQuality: "STRONG",
          summary:
            "Clean vector layouts, standard corporate typography, and authentic stock photography.",
          signals: [
            {
              category: "typography",
              title: "Consistent typography and vector paths",
              observation: "Mathematically sharp vector outlines and uniform kerning.",
              location: "Header and logo elements",
              severity: "LOW",
              confidence: "HIGH",
            },
          ],
          supportingEvidence: ["No diffusion artifacts or anatomical morphing."],
          contradictoryEvidence: [],
          limitations: [],
        }),
      },
      {
        name: "7. Screenshot",
        expectedCategory: "LIKELY_HUMAN",
        rawResponseJson: JSON.stringify({
          verdict: "LIKELY_HUMAN",
          aiLikelihood: 3,
          confidence: "HIGH",
          evidenceQuality: "STRONG",
          summary:
            "Standard operating system UI rendering with pixel-aligned fonts, window drop shadows, and exact UI icons.",
          signals: [
            {
              category: "geometry",
              title: "Sub-pixel font rendering",
              observation: "Sub-pixel anti-aliasing consistent with standard OS text rasterizer.",
              location: "UI text fields",
              severity: "LOW",
              confidence: "HIGH",
            },
          ],
          supportingEvidence: ["Exact standard system fonts."],
          contradictoryEvidence: [],
          limitations: [],
        }),
      },
      {
        name: "8. Edited/composited image",
        expectedCategory: "LIKELY_AI",
        rawResponseJson: JSON.stringify({
          verdict: "LIKELY_AI",
          aiLikelihood: 72,
          confidence: "MEDIUM",
          evidenceQuality: "GOOD",
          summary: "Composite containing AI-generated elements merged with manual photo layers.",
          signals: [
            {
              category: "lighting",
              title: "Lighting mismatch between composite layers",
              observation:
                "Subject lighting direction conflicts with environmental background shadows.",
              location: "Foreground subject edge",
              severity: "HIGH",
              confidence: "MEDIUM",
            },
          ],
          supportingEvidence: [
            "Background displays natural lens blur while foreground has generative textures.",
          ],
          contradictoryEvidence: [],
          limitations: ["Multi-source composite."],
        }),
      },
      {
        name: "9. Low-resolution image",
        expectedCategory: "INCONCLUSIVE",
        rawResponseJson: JSON.stringify({
          verdict: "INCONCLUSIVE",
          aiLikelihood: 50,
          confidence: "LOW",
          evidenceQuality: "INSUFFICIENT",
          summary:
            "Pixel resolution is too degraded to discern authentic sensor grain from generative artifacts.",
          signals: [],
          supportingEvidence: [],
          contradictoryEvidence: [],
          limitations: ["Severe compression and low pixel count prevent definitive analysis."],
        }),
      },
      {
        name: "10. Corrupted/invalid image",
        expectedCategory: "ERROR",
        rawBytes: new Uint8Array([0, 1, 2, 3, 4, 5]),
        mimeType: "image/jpeg",
      },
    ];

    evaluationFixtures.forEach((fixture) => {
      it(`evaluates fixture: ${fixture.name}`, async () => {
        if (fixture.expectedCategory === "ERROR") {
          await expect(
            inspectAndNormalizeImage({
              imageBytes: fixture.rawBytes!,
              claimedMimeType: fixture.mimeType!,
              filename: "corrupt.jpg",
            }),
          ).rejects.toThrow();
        } else {
          const parsed = parseImageAnalysisJson(
            fixture.rawResponseJson!,
            mockFileProps,
            "Standard Definition",
          );
          const actualCategory =
            parsed.verdict === "likely_ai" || parsed.verdict === "likely_ai_generated"
              ? "LIKELY_AI"
              : parsed.verdict === "likely_human" || parsed.verdict === "likely_human_created"
                ? "LIKELY_HUMAN"
                : "INCONCLUSIVE";

          expect(actualCategory).toBe(fixture.expectedCategory);
          expect(parsed.ai_likelihood).toBeGreaterThanOrEqual(0);
          expect(parsed.ai_likelihood).toBeLessThanOrEqual(100);
          expect(["low", "medium", "high"]).toContain(parsed.confidence);
          expect(["INSUFFICIENT", "LIMITED", "GOOD", "STRONG"]).toContain(parsed.evidenceQuality);
          if (fixture.expectedCategory === "INCONCLUSIVE") {
            expect(["INSUFFICIENT", "LIMITED"]).toContain(parsed.evidenceQuality);
          }
        }
      });
    });

    it("accepts null values for optional LLM fields such as abstentionReason and location", () => {
      const payloadWithNulls = JSON.stringify({
        verdict: "likely_ai_generated",
        aiLikelihood: 82,
        confidence: "high",
        evidenceQuality: "GOOD",
        summary:
          "Multiple coherent synthetic generation cues detected across shading and graphics.",
        evidenceSignals: [
          {
            category: "texture_pixel",
            signal: "Over-smoothed surface shading",
            assessment: "supporting_ai",
            strength: "high",
            explanation: "Gradients lack natural camera micro-grain across subject highlights.",
            location: null,
          },
          {
            category: "geometry",
            signal: "Asymmetric emblem contour",
            assessment: "supporting_ai",
            strength: "medium",
            explanation: "Ornamental border curves diverge in symmetry.",
            location: "Top badge",
          },
        ],
        supportingEvidence: ["Smooth gradients", "Asymmetric curves"],
        contradictoryEvidence: null,
        limitations: null,
        abstentionReason: null,
      });

      const parsed = parseImageAnalysisJson(payloadWithNulls, mockFileProps, "High Definition");
      expect(parsed.verdict).toBe("likely_ai_generated");
      expect(parsed.abstentionReason).toBeUndefined();
      expect(parsed.signals[0]?.location).toBe("Global scene");
    });
  });
});
