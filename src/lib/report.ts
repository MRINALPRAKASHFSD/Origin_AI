import type { AnalysisResult } from "./analysis";
import type { ImageAnalysisResult } from "./image-analysis";
import {
  buildMarkdownVerificationReport,
  buildVerificationReportData,
} from "./verification-report";
import {
  buildImageMarkdownVerificationReport,
  buildImageVerificationReportData,
} from "./image-verification-report";

export function buildMarkdownReport(s: {
  id: string;
  created_at: string;
  model: string;
  input_text: string;
  result: AnalysisResult | ImageAnalysisResult;
}): string {
  const isImage =
    (s.result as { modality?: string })?.modality === "image" ||
    "fileProperties" in (s.result as unknown as Record<string, unknown>);

  if (isImage) {
    const data = buildImageVerificationReportData(
      s as {
        id: string;
        created_at: string;
        model: string;
        input_text: string;
        result: ImageAnalysisResult;
      },
    );
    return buildImageMarkdownVerificationReport(data);
  }

  const data = buildVerificationReportData(
    s as {
      id: string;
      created_at: string;
      model: string;
      input_text: string;
      result: AnalysisResult;
    },
  );
  return buildMarkdownVerificationReport(data);
}
