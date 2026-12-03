import { describe, it, expect } from "vitest";
import {
  computeTextStatistics,
  computeSegmentMetrics,
  buildVerificationReportData,
  buildMarkdownVerificationReport,
  VERIFIED_SECURITY_CONTROLS,
  VERIFIED_FAILURE_BOUNDARIES,
  LIFECYCLE_STAGES,
} from "@/lib/verification-report";
import type { AnalysisResult } from "@/lib/analysis";

describe("verification-report", () => {
  const sampleText =
    "Quantum computing represents a fundamental shift in information processing paradigms. " +
    "Unlike classical computers that use bits, quantum computers leverage qubits to perform complex calculations. " +
    "This capability enables unprecedented computational speed for specific algorithms.";

  const mockResult: AnalysisResult = {
    verdict: "likely_ai",
    ai_likelihood: 88,
    confidence: "high",
    summary:
      "The submitted text exhibits uniform syntactic cadences and predictable token transitions indicative of machine generation.",
    signals: [
      {
        name: "Low Perplexity",
        direction: "ai",
        explanation: "Transitions between technical terms follow canonical statistical patterns.",
      },
      {
        name: "Lexical Diversity",
        direction: "human",
        explanation: "Contains precise domain terminology.",
      },
    ],
    segments: [
      {
        text: "Quantum computing represents a fundamental shift in information processing paradigms. ",
        assessment: "ai",
        reason: "Formulaic topic sentence with textbook phrasing.",
      },
      {
        text: "Unlike classical computers that use bits, quantum computers leverage qubits to perform complex calculations. ",
        assessment: "ai",
        reason: "Standard pedagogical juxtaposition.",
      },
      {
        text: "This capability enables unprecedented computational speed for specific algorithms.",
        assessment: "human",
        reason: "Natural closing sentence.",
      },
    ],
    limitations: [
      "Technical descriptions naturally feature rigid grammatical structure.",
      "Sample length is under 1,000 words.",
    ],
  };

  const sampleScan = {
    id: "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
    created_at: "2026-10-24T06:30:00.000Z",
    model: "internal-generic-engine",
    input_text: sampleText,
    result: mockResult,
  };

  describe("computeTextStatistics", () => {
    it("computes accurate structural metrics", () => {
      const stats = computeTextStatistics(sampleText);
      expect(stats.characters).toBe(sampleText.length);
      expect(stats.charactersNoSpaces).toBe(sampleText.replace(/\s/g, "").length);
      expect(stats.words).toBe(33);
      expect(stats.sentences).toBe(3);
      expect(stats.paragraphs).toBe(1);
      expect(stats.averageWordLength).toBeGreaterThan(0);
      expect(stats.averageSentenceLengthWords).toBeCloseTo(33 / 3, 1);
      expect(stats.whitespaceRatio).toBeGreaterThan(0);
      expect(stats.alphabeticRatio).toBeGreaterThan(0.7);
      expect(stats.vocabularySize).toBeGreaterThan(15);
      expect(stats.uniqueWordRatio).toBeGreaterThan(0);
      expect(stats.tokenEstimate).toBeGreaterThan(20);
    });

    it("handles empty or boundary strings gracefully", () => {
      const emptyStats = computeTextStatistics("");
      expect(emptyStats.characters).toBe(0);
      expect(emptyStats.words).toBe(0);
      expect(emptyStats.sentences).toBe(0);
      expect(emptyStats.paragraphs).toBe(0);
      expect(emptyStats.averageWordLength).toBe(0);
    });
  });

  describe("computeSegmentMetrics", () => {
    it("calculates segment offsets, counts, and verifies verbatim reconstruction", () => {
      const segMetrics = computeSegmentMetrics(mockResult.segments, sampleText);
      expect(segMetrics.totalSegments).toBe(3);
      expect(segMetrics.aiSegments).toBe(2);
      expect(segMetrics.humanSegments).toBe(1);
      expect(segMetrics.uncertainSegments).toBe(0);
      expect(segMetrics.reconstructionMatches).toBe(true);

      expect(segMetrics.segments[0]?.startChar).toBe(0);
      expect(segMetrics.segments[0]?.endChar).toBe(mockResult.segments[0]?.text.length);
      expect(segMetrics.segments[1]?.startChar).toBe(mockResult.segments[0]?.text.length);
    });

    it("detects when segment concatenation diverges from original text", () => {
      const alteredSegments = [
        { text: "Different text", assessment: "ai" as const, reason: "altered" },
      ];
      const segMetrics = computeSegmentMetrics(alteredSegments, sampleText);
      expect(segMetrics.reconstructionMatches).toBe(false);
    });
  });

  describe("buildVerificationReportData", () => {
    it("assembles complete verification report data structures", () => {
      const data = buildVerificationReportData(sampleScan);
      expect(data.scanId).toBe(sampleScan.id);
      expect(data.verdict).toBe("likely_ai");
      expect(data.aiLikelihood).toBe(88);
      expect(data.humanLikelihood).toBe(12);
      expect(data.securityControls.length).toBe(VERIFIED_SECURITY_CONTROLS.length);
      expect(data.failureBoundaries.length).toBe(VERIFIED_FAILURE_BOUNDARIES.length);
      expect(data.lifecycleStages.length).toBe(LIFECYCLE_STAGES.length);
      expect(data.summaryScore.scorePercent).toBe(100);
    });
  });

  describe("buildMarkdownVerificationReport", () => {
    it("renders a comprehensive markdown report with all required sections", () => {
      const data = buildVerificationReportData(sampleScan);
      const markdown = buildMarkdownVerificationReport(data);

      // Verify essential sections
      expect(markdown).toContain("1. Executive Summary");
      expect(markdown).toContain("2. Analysis Overview");
      expect(markdown).toContain("3. Text Statistics");
      expect(markdown).toContain("4. Detection / Classification Results");
      expect(markdown).toContain("5. Segment-Level Analysis");
      expect(markdown).toContain("6. Security Verification Matrix");
      expect(markdown).toContain("7. Authentication & Authorization Verification");
      expect(markdown).toContain("8. Rate Limiting & Quota Verification");
      expect(markdown).toContain("9. Error Handling & Failure-Boundary Verification");
      expect(markdown).toContain("10. Request Lifecycle Verification");
      expect(markdown).toContain("11. Performance & Reliability Metrics");
      expect(markdown).toContain("12. Data Integrity Checks");
      expect(markdown).toContain("13. Database Persistence Verification");
      expect(markdown).toContain("14. Test Coverage Summary");
      expect(markdown).toContain("15. Security Control Matrix (Summary)");
      expect(markdown).toContain("16. Overall Verification Score");
      expect(markdown).toContain("17. Scope, Exclusions & Limitations");

      // Verify generic terminology (NO provider / model leak)
      expect(markdown).toContain("AI Analysis Service");
      expect(markdown).not.toMatch(/groq/i);
      expect(markdown).not.toMatch(/openai/i);
      expect(markdown).not.toMatch(/anthropic/i);
      expect(markdown).not.toMatch(/gpt-oss-20b/i);

      // Verify unmeasured metrics are explicitly labeled
      expect(markdown).toContain("Not measured — instrumentation required");

      // Verify disclaimer present
      expect(markdown).toContain("Scientific & Academic Disclaimer");
    });
  });
});
