import { describe, expect, it } from "vitest";
import {
  InvalidAnalysisResultError,
  parseAnalysisJson,
  parseAnalysisResult,
} from "@/lib/analysis.validation";

const inputText = "a".repeat(200);
const validResult = {
  verdict: "inconclusive",
  ai_likelihood: 50,
  confidence: "low",
  summary: "The evidence is limited and should be treated cautiously.",
  signals: ["one", "two", "three", "four"].map((name) => ({
    name,
    direction: "neutral",
    explanation: "This is a bounded explanation.",
  })),
  segments: [{ text: inputText, assessment: "uncertain", reason: "The evidence is mixed." }],
  limitations: ["Short context.", "Model estimate only."],
};

describe("analysis result validation", () => {
  it("accepts a complete result and preserves the submitted passage", () => {
    expect(parseAnalysisResult(validResult, inputText)).toEqual(validResult);
  });

  it("rejects malformed JSON", () => {
    expect(() => parseAnalysisJson("not json", inputText)).toThrow(InvalidAnalysisResultError);
  });

  it.each([
    ["missing required field", { ...validResult, summary: undefined }],
    ["invalid likelihood", { ...validResult, ai_likelihood: 101 }],
    ["invalid confidence", { ...validResult, confidence: "certain" }],
    ["inconsistent confidence", { ...validResult, confidence: "high" }],
    [
      "invalid segment",
      { ...validResult, segments: [{ ...validResult.segments[0], assessment: "maybe" }] },
    ],
    [
      "invalid signal",
      { ...validResult, signals: [{ ...validResult.signals[0], direction: "maybe" }] },
    ],
    ["too few caveats", { ...validResult, limitations: ["Only one."] }],
    [
      "incomplete passages",
      { ...validResult, segments: [{ ...validResult.segments[0], text: "a" }] },
    ],
  ])("rejects %s", (_name, result) => {
    expect(() => parseAnalysisResult(result, inputText)).toThrow(InvalidAnalysisResultError);
  });

  it("rejects passages that do not reconstruct the input", () => {
    expect(() =>
      parseAnalysisResult(
        { ...validResult, segments: [{ ...validResult.segments[0], text: "b".repeat(200) }] },
        inputText,
      ),
    ).toThrow(InvalidAnalysisResultError);
  });
});
