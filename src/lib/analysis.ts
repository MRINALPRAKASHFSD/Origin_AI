// Shared, browser-safe types and rules for text analysis.
export const MIN_CHARS = 200;
export const MAX_CHARS = 20000;

export type Verdict = "likely_ai" | "likely_human" | "mixed" | "inconclusive";
export type Direction = "ai" | "human" | "neutral";
export type Assessment = "ai" | "human" | "uncertain";

export interface AnalysisResult {
  verdict: Verdict;
  ai_likelihood: number;
  confidence: "low" | "medium" | "high";
  summary: string;
  signals: { name: string; direction: Direction; explanation: string }[];
  segments: { text: string; assessment: Assessment; reason: string }[];
  limitations: string[];
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  likely_ai: "Likely AI-generated",
  likely_human: "Likely human-written",
  mixed: "Mixed / AI-assisted",
  inconclusive: "Inconclusive",
};

export function validateText(text: string): string | null {
  const t = text.trim();
  if (t.length < MIN_CHARS)
    return `Please provide at least ${MIN_CHARS} characters for a meaningful analysis.`;
  if (t.length > MAX_CHARS)
    return `Text is limited to ${MAX_CHARS.toLocaleString()} characters per scan.`;
  return null;
}
