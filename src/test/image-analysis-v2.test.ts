import { describe, it, expect } from "vitest";
import {
  validateFileExtension,
  validateFilePrefix,
  MIME_EXTENSION_MAP,
} from "@/lib/file-validation";
import { inspectAndNormalizeImage } from "@/lib/image-normalization";
import { aggregateEvidenceSignals, parseImageAnalysisJson } from "@/lib/image-analysis.validation";
import {
  calculateBenchmarkMetrics,
  formatBenchmarkReport,
  type LabeledImageFixture,
} from "@/lib/image-benchmark";
import {
  buildImageVerificationReportData,
  buildImageMarkdownVerificationReport,
  VERIFIED_IMAGE_SECURITY_CONTROLS,
} from "@/lib/image-verification-report";
import type { ImageAnalysisResult, ImageFileProperties } from "@/lib/image-analysis";

const mockFileProps: ImageFileProperties = {
  filename: "sample-forensic.png",
  fileSize: 524288,
  mimeType: "image/png",
  format: "PNG",
  width: 1920,
  height: 1080,
  aspectRatio: "16:9",
  megapixels: 2.07,
  sha256Hash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
};

describe("Image Detection V2 — Comprehensive Verification Suite", () => {
  describe("Input Validation & Decompression Bomb Resistance", () => {
    it("validates file extension against verified MIME type", () => {
      expect(() => validateFileExtension("photo.jpg", "image/jpeg")).not.toThrow();
      expect(() => validateFileExtension("photo.jpeg", "image/jpeg")).not.toThrow();
      expect(() => validateFileExtension("photo.png", "image/png")).not.toThrow();
      expect(() => validateFileExtension("photo.webp", "image/webp")).not.toThrow();
    });

    it("rejects extension/MIME mismatch (spoofed executable)", () => {
      expect(() => validateFileExtension("malicious.exe", "image/png")).toThrow();
    });

    it("rejects files exceeding 40 Megapixel decompression boundary", () => {
      // 10,000 x 5,000 = 50 MP > 40 MP limit
      const headerBytes = new Uint8Array(32);
      // Construct PNG header
      headerBytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      // IHDR chunk: length 13, 'IHDR', width 10000, height 5000
      const view = new DataView(headerBytes.buffer);
      view.setUint32(8, 13);
      headerBytes.set([0x49, 0x48, 0x44, 0x52], 12);
      view.setUint32(16, 10000);
      view.setUint32(20, 5000);

      expect(() => validateFilePrefix({ bytes: headerBytes, contentType: "image/png" })).toThrow();
    });

    it("rejects images smaller than minimum dimension bounds (16x16)", () => {
      const headerBytes = new Uint8Array(32);
      headerBytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const view = new DataView(headerBytes.buffer);
      view.setUint32(8, 13);
      headerBytes.set([0x49, 0x48, 0x44, 0x52], 12);
      view.setUint32(16, 12); // width 12 < 16
      view.setUint32(20, 12); // height 12 < 16

      expect(() =>
        validateFilePrefix({
          bytes: headerBytes,
          contentType: "image/png",
          enforceMinDimensions: true,
        }),
      ).toThrow();
    });
  });

  describe("Multi-Signal Evidence Aggregation & Correlation Dampening", () => {
    it("classifies strong convergent AI signals as likely_ai_generated", () => {
      const signals = [
        {
          category: "anatomy" as const,
          signal: "Malformed finger joints and phantom digits",
          assessment: "supporting_ai" as const,
          strength: "high" as const,
          explanation: "Hand displays 6 articulated digits with irregular joint connections.",
          location: "Subject left hand",
        },
        {
          category: "texture_pixel" as const,
          signal: "Absence of natural skin pores and micro-texture",
          assessment: "supporting_ai" as const,
          strength: "high" as const,
          explanation: "Facial skin displays uniform synthetic latent smoothing.",
          location: "Cheek and forehead",
        },
        {
          category: "scene_semantics" as const,
          signal: "Physically impossible earring integration",
          assessment: "supporting_ai" as const,
          strength: "medium" as const,
          explanation: "Jewelry passes through earlobe cartilage without piercing hole.",
          location: "Right ear",
        },
      ];

      const res = aggregateEvidenceSignals(signals, "likely_ai_generated");
      expect(res.verdict).toBe("likely_ai_generated");
      expect(res.aiLikelihood).toBeGreaterThanOrEqual(75);
      expect(["medium", "high"]).toContain(res.confidence);
      expect(res.evidenceSignals.length).toBe(3);
      expect(res.abstentionReason).toBeUndefined();
    });

    it("classifies strong convergent human signals as likely_human_created", () => {
      const signals = [
        {
          category: "texture_pixel" as const,
          signal: "Uniform ISO camera sensor noise",
          assessment: "supporting_human" as const,
          strength: "high" as const,
          explanation:
            "High-frequency Poisson sensor noise distributed naturally across RGB channels.",
          location: "Shadow regions",
        },
        {
          category: "lighting" as const,
          signal: "Coherent optical focal plane and depth-of-field",
          assessment: "supporting_human" as const,
          strength: "high" as const,
          explanation: "Thin lens bokeh conforms to optical circle of confusion standards.",
          location: "Background bokeh",
        },
        {
          category: "geometry" as const,
          signal: "True vanishing point geometric alignment",
          assessment: "supporting_human" as const,
          strength: "medium" as const,
          explanation: "Architectural lines converge precisely at physical vanishing points.",
          location: "Horizon line",
        },
      ];

      const res = aggregateEvidenceSignals(signals, "likely_human_created");
      expect(res.verdict).toBe("likely_human_created");
      expect(res.aiLikelihood).toBeLessThanOrEqual(25);
      expect(["medium", "high"]).toContain(res.confidence);
      expect(res.evidenceSignals.length).toBe(3);
      expect(res.abstentionReason).toBeUndefined();
    });

    it("applies 50% correlation dampening to clustered photometric signals (lighting + shadows + reflections)", () => {
      const signals = [
        {
          category: "lighting" as const,
          signal: "Primary directional light vector",
          assessment: "supporting_ai" as const,
          strength: "high" as const, // +18
          explanation: "Light angles contradict key light source.",
        },
        {
          category: "lighting" as const,
          signal: "Secondary shadow geometry divergence",
          assessment: "supporting_ai" as const,
          strength: "high" as const, // correlated: dampened to +9
          explanation: "Drop shadows cast at contradictory 45-degree angle.",
        },
        {
          category: "lighting" as const,
          signal: "Specular highlight reflection mismatch",
          assessment: "supporting_ai" as const,
          strength: "medium" as const, // correlated: dampened to +5
          explanation: "Corneal reflections do not reflect window illumination source.",
        },
      ];

      const res = aggregateEvidenceSignals(signals, "likely_ai_generated");
      expect(res.aggregation.dampeningApplied).toBe(true);
      expect(res.aggregation.dampeningReason).toContain("Photometric");

      // Verify individual signals record dampened contributions
      const secondSignal = res.evidenceSignals[1]!;
      expect(secondSignal.correlationGroup).toBe("photometric");
      expect(secondSignal.scoreContribution).toBe(8); // 16 * 0.5 = 8

      const thirdSignal = res.evidenceSignals[2]!;
      expect(thirdSignal.correlationGroup).toBe("photometric");
      expect(thirdSignal.scoreContribution).toBe(5); // round(10 * 0.5) = 5
    });

    it("abstains with inconclusive verdict when evidence is contradictory", () => {
      const signals = [
        {
          category: "anatomy" as const,
          signal: "Severe facial distortion",
          assessment: "supporting_ai" as const,
          strength: "high" as const,
          explanation: "Asymmetrical pupils and malformed dental structures.",
        },
        {
          category: "texture_pixel" as const,
          signal: "Natural sensor grain",
          assessment: "supporting_human" as const,
          strength: "high" as const,
          explanation: "Definite camera sensor Bayer pattern noise profile.",
        },
      ];

      const res = aggregateEvidenceSignals(signals, "inconclusive");
      expect(res.verdict).toBe("inconclusive");
      expect(res.confidence).toBe("low");
      expect(res.abstentionReason).toBeDefined();
      expect(res.abstentionReason).toContain("Contradictory visual evidence");
    });

    it("abstains with inconclusive verdict when signals are all inconclusive or absent", () => {
      const signals = [
        {
          category: "provenance_metadata" as const,
          signal: "Missing camera metadata",
          assessment: "inconclusive" as const,
          strength: "low" as const,
          explanation: "Metadata stripped by social media compression.",
        },
        {
          category: "general" as const,
          signal: "Standard resolution",
          assessment: "inconclusive" as const,
          strength: "low" as const,
          explanation: "Image resolution is ambiguous.",
        },
      ];

      const res = aggregateEvidenceSignals(signals, "inconclusive");
      expect(res.verdict).toBe("inconclusive");
      expect(res.confidence).toBe("low");
      expect(res.abstentionReason).toBeDefined();
    });

    it("guarantees AI likelihood index strictly remains between 0 and 100", () => {
      // Create excessive synthetic signals
      const extremeAiSignals = Array.from({ length: 15 }, (_, i) => ({
        category: "scene_semantics" as const,
        signal: `Synthetic anomaly ${i}`,
        assessment: "supporting_ai" as const,
        strength: "high" as const,
        explanation: "Overt synthetic artifact.",
      }));

      const resAi = aggregateEvidenceSignals(extremeAiSignals, "likely_ai_generated");
      expect(resAi.aiLikelihood).toBeLessThanOrEqual(100);
      expect(resAi.aiLikelihood).toBeGreaterThanOrEqual(0);

      // Create excessive human signals
      const extremeHumanSignals = Array.from({ length: 15 }, (_, i) => ({
        category: "texture_pixel" as const,
        signal: `Authentic cue ${i}`,
        assessment: "supporting_human" as const,
        strength: "high" as const,
        explanation: "Authentic optical marker.",
      }));

      const resHuman = aggregateEvidenceSignals(extremeHumanSignals, "likely_human_created");
      expect(resHuman.aiLikelihood).toBeGreaterThanOrEqual(0);
      expect(resHuman.aiLikelihood).toBeLessThanOrEqual(100);
    });
  });

  describe("Detection Benchmark Framework & Metrics Utility", () => {
    it("handles pending benchmark status honestly without fabricating figures", () => {
      const emptyFixtures: LabeledImageFixture[] = [];
      const metrics = calculateBenchmarkMetrics(emptyFixtures);

      expect(metrics.benchmarkStatus).toBe("PENDING_LABELED_DATASET");
      expect(metrics.totalEvaluated).toBe(0);
      expect(metrics.accuracy).toBeNull();
      expect(metrics.f1Score).toBeNull();

      const report = formatBenchmarkReport(metrics);
      expect(report).toContain(
        "Benchmark performance: Not measured — labeled evaluation dataset required.",
      );
      expect(report).toContain("PENDING LABELED DATASET");
    });

    it("calculates accurate confusion matrix, precision, recall, and F1 on labeled evaluations", () => {
      const labeledFixtures: LabeledImageFixture[] = [
        {
          id: "fix-1",
          filename: "ai_portrait.png",
          groundTruth: "ai",
          predictedVerdict: "likely_ai_generated",
          aiLikelihood: 88,
          confidence: "high",
        },
        {
          id: "fix-2",
          filename: "ai_art.png",
          groundTruth: "ai",
          predictedVerdict: "likely_ai_generated",
          aiLikelihood: 92,
          confidence: "high",
        },
        {
          id: "fix-3",
          filename: "camera_photo.jpg",
          groundTruth: "human",
          predictedVerdict: "likely_human_created",
          aiLikelihood: 12,
          confidence: "high",
        },
        {
          id: "fix-4",
          filename: "screenshot.png",
          groundTruth: "human",
          predictedVerdict: "likely_human_created",
          aiLikelihood: 15,
          confidence: "medium",
        },
        {
          id: "fix-5",
          filename: "ambiguous_render.png",
          groundTruth: "unknown",
          predictedVerdict: "inconclusive",
          aiLikelihood: 50,
          confidence: "low",
        },
      ];

      const metrics = calculateBenchmarkMetrics(labeledFixtures);
      expect(metrics.benchmarkStatus).toBe("MEASURED");
      expect(metrics.totalEvaluated).toBe(5);
      expect(metrics.decisiveEvaluated).toBe(4); // 2 AI + 2 Human
      expect(metrics.confusionMatrix.inconclusive).toBe(1); // 1 inconclusive
      expect(metrics.accuracy).toBe(1.0); // 4/4 correct
      expect(metrics.precision).toBe(1.0);
      expect(metrics.recall).toBe(1.0);
      expect(metrics.f1Score).toBe(1.0);
      expect(metrics.confusionMatrix.tp).toBe(2);
      expect(metrics.confusionMatrix.tn).toBe(2);
      expect(metrics.confusionMatrix.fp).toBe(0);
      expect(metrics.confusionMatrix.fn).toBe(0);
    });
  });

  describe("System Security Verification vs Detection Metrics Separation", () => {
    it("reports exactly verified security controls and separates them from empirical detection metrics", () => {
      const mockResult: ImageAnalysisResult = {
        analysisStatus: "COMPLETED",
        modality: "image",
        verdict: "likely_ai_generated",
        ai_likelihood: 88,
        aiLikelihood: 88,
        confidence: "high",
        evidenceQuality: "STRONG",
        summary:
          "Synthetic visual characteristics isolated across multiple independent categories.",
        fileProperties: mockFileProps,
        qualityMetrics: {
          resolutionAssessment: "High Definition",
          compressionIndicators: "Lossless PNG",
          noiseIndicators: "Absence of authentic camera sensor noise",
          sharpnessBlur: "Artificial focal plane",
          visualConsistency: "Global coherence with localized artifacts",
        },
        forensicIndicators: {
          syntheticGeneration: {
            detected: true,
            confidence: "high",
            indicators: ["Generative facial smoothing"],
          },
          manipulation: { detected: false, confidence: "low", indicators: [] },
          artifacts: { detected: true, indicators: ["Boundary oversmoothing"] },
          edgeConsistency: "Evaluated",
          textureConsistency: "Evaluated",
          lightingShadowConsistency: "Evaluated",
          geometryPerspective: "Evaluated",
          repeatedPatterns: "Evaluated",
        },
        signals: [],
        evidenceSignals: [
          {
            category: "texture_pixel",
            signal: "Generative facial smoothing",
            assessment: "supporting_ai",
            strength: "high",
            scoreContribution: 18,
            explanation: "Lack of natural pores.",
          },
        ],
        findings: [],
        regions: [],
        supportingEvidence: ["Oversmoothed skin."],
        contradictoryEvidence: [],
        metadataObservations: [],
        limitations: ["Probabilistic assessment."],
      };

      const reportData = buildImageVerificationReportData({
        id: "scan-test-v2",
        created_at: new Date().toISOString(),
        model: "AI Analysis Service",
        input_text: "sample-forensic.png",
        user_id: "user-123",
        result: mockResult,
        file_properties: mockFileProps,
        modality: "image",
      });

      expect(reportData.securityControls.length).toBe(40);
      expect(reportData.summaryScore.verifiedControls).toBe(40);
      expect(reportData.summaryScore.scorePercent).toBe(100);

      const markdown = buildImageMarkdownVerificationReport(reportData);

      // Verify Section 24 exists and contains the architectural separation statement
      expect(markdown).toContain("24. Detection Metrics vs. System Security Verification");
      expect(markdown).toContain(
        "Technical security verification must NEVER be represented as detection accuracy.",
      );
      expect(markdown).toContain(
        "Benchmark performance: Not measured — labeled evaluation dataset required.",
      );

      // Verify Section 2 Image Evidence Summary exists
      expect(markdown).toContain("2. Image Evidence Summary");
      expect(markdown).toContain("Total Evidence Signals");

      // Verify ZERO provider / model / secret leaks
      expect(markdown).not.toMatch(/groq/i);
      expect(markdown).not.toMatch(/openai/i);
      expect(markdown).not.toMatch(/qwen/i);
      expect(markdown).not.toMatch(/llama/i);
      expect(markdown).toContain("AI Analysis Service");
    });
  });
});
