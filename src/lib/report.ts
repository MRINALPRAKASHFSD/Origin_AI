import type { AnalysisResult } from "./analysis";
import {
  buildMarkdownVerificationReport,
  buildVerificationReportData,
} from "./verification-report";

export function buildMarkdownReport(s: {
  id: string;
  created_at: string;
  model: string;
  input_text: string;
  result: AnalysisResult;
}): string {
  const data = buildVerificationReportData(s);
  return buildMarkdownVerificationReport(data);
}
