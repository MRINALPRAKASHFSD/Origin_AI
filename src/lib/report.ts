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

export interface ReportScanInput {
  id: string;
  created_at: string;
  model: string;
  input_text: string;
  result: AnalysisResult | ImageAnalysisResult;
}

export interface GeneratedPdfReport {
  bytes: Uint8Array;
  filename: string;
  mimeType: "application/pdf";
}

function isImageScanResult(result: AnalysisResult | ImageAnalysisResult): boolean {
  return (
    (result as { modality?: string })?.modality === "image" ||
    "fileProperties" in (result as unknown as Record<string, unknown>)
  );
}

export function buildMarkdownReport(s: ReportScanInput): string {
  if (isImageScanResult(s.result)) {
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

/**
 * Dynamically generates a genuine PDF verification report for both image and text scans
 * while preserving the lazy code-split boundary for `pdf-lib`.
 */
export async function buildPdfReport(s: ReportScanInput): Promise<GeneratedPdfReport> {
  const shortId = s.id.slice(0, 8) || "report";
  const filename = `origin-verification-report-${shortId}.pdf`;

  if (isImageScanResult(s.result)) {
    const data = buildImageVerificationReportData(
      s as {
        id: string;
        created_at: string;
        model: string;
        input_text: string;
        result: ImageAnalysisResult;
      },
    );
    const { buildImageVerificationPdf } = await import("./image-report-pdf");
    const bytes = await buildImageVerificationPdf(data);
    return { bytes, filename, mimeType: "application/pdf" };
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
  const { buildTextVerificationPdf } = await import("./text-report-pdf");
  const bytes = await buildTextVerificationPdf(data);
  return { bytes, filename, mimeType: "application/pdf" };
}
