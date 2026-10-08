import { z } from "zod";
import type { AnalysisResult } from "./analysis";

const nonEmptyString = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((value) => value.trim().length > 0);

export const analysisResultSchema = z
  .object({
    verdict: z.enum(["likely_ai", "likely_human", "mixed", "inconclusive"]),
    ai_likelihood: z.number().int().min(0).max(100),
    confidence: z.enum(["low", "medium", "high"]),
    summary: nonEmptyString(2_000),
    signals: z
      .array(
        z
          .object({
            name: nonEmptyString(120),
            direction: z.enum(["ai", "human", "neutral"]),
            explanation: nonEmptyString(1_000),
          })
          .strict(),
      )
      .min(4)
      .max(8),
    segments: z
      .array(
        z
          .object({
            text: nonEmptyString(20_000),
            assessment: z.enum(["ai", "human", "uncertain"]),
            reason: nonEmptyString(1_000),
          })
          .strict(),
      )
      .min(1)
      .max(40),
    limitations: z.array(nonEmptyString(500)).min(2).max(4),
  })
  .strict()
  .superRefine((result, context) => {
    if (result.verdict === "inconclusive" && result.confidence === "high") {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Inconclusive results cannot have high confidence.",
      });
    }
  });

export class InvalidAnalysisResultError extends Error {
  constructor() {
    super("The analysis returned an invalid result.");
    this.name = "InvalidAnalysisResultError";
  }
}

export function parseAnalysisJson(raw: string, inputText: string): AnalysisResult {
  try {
    return parseAnalysisResult(JSON.parse(raw), inputText);
  } catch (error) {
    if (error instanceof InvalidAnalysisResultError) throw error;
    throw new InvalidAnalysisResultError();
  }
}

export function parseAnalysisResult(value: unknown, inputText: string): AnalysisResult {
  const parsed = analysisResultSchema.safeParse(value);
  if (
    !parsed.success ||
    parsed.data.segments.map((segment) => segment.text).join("") !== inputText
  ) {
    throw new InvalidAnalysisResultError();
  }
  return parsed.data;
}
