import { BRAND } from "./brand";
import type { ImageVerificationReportData } from "./image-verification-report";
import { PdfReportComposer } from "./pdf-composer";

function fmtMs(v?: number): string {
  return typeof v === "number" ? `${v} ms` : "NOT MEASURED — runtime timing not recorded";
}

function fmtBytes(bytes?: number): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes)) return "N/A";
  return `${(bytes / 1024).toFixed(1)} KB (${bytes.toLocaleString()} bytes)`;
}

/**
 * Generates a complete, multi-page, print-ready PDF verification report
 * for persisted or evaluated Origin AI image scans using `pdf-lib`.
 */
export async function buildImageVerificationPdf(
  data: ImageVerificationReportData,
): Promise<Uint8Array> {
  const res = data.result;
  const fp = res.fileProperties;
  const qm = res.qualityMetrics;
  const fi = res.forensicIndicators;
  const sm = res.structuralMetrics;

  const pdf = await PdfReportComposer.create({
    title: `${BRAND.name} Image Forensic Verification Report (${data.scanId})`,
    subject: `Forensic Verification & Security Audit for ${fp?.filename ?? "Uploaded Image"}`,
    createdAt: data.timestamp,
  });

  const isCalibrated = data.scoreSemantics?.calibrationStatus === "calibrated";
  const semanticsNote = isCalibrated
    ? "Calibrated probability estimate"
    : "Uncalibrated heuristic index (not a calibrated probability)";

  const totalControls = data.securityControls.length;
  const passedControls = data.securityControls.filter((c) => c.status === "PASS").length;
  const totalBoundaries = data.failureBoundaries.length;
  const passedBoundaries = data.failureBoundaries.filter((b) => b.status === "PASS").length;
  const categoryCount = new Set(data.securityControls.map((c) => c.category)).size;

