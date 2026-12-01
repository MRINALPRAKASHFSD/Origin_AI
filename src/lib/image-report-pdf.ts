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

  // COVER HEADER & METADATA STRIP
  pdf.addCoverHeader({
    brandName: BRAND.name,
    reportTitle: "Image Forensic Verification & Security Audit Report",
    subtitle:
      "Multimodal visual forensics, pixel telemetry, security control matrix, and boundary verification.",
    scanId: data.scanId,
    verdictLabel: data.verdictLabel,
    confidence: data.confidence,
    aiLikelihood: data.aiLikelihood,
    scoreSemanticsNote: semanticsNote,
    metadataItems: [
      { label: "Filename", value: fp?.filename ?? "Uploaded image" },
      { label: "File Type", value: `${fp?.mimeType ?? "unknown"} (${fp?.format ?? "UNKNOWN"})` },
      {
        label: "Dimensions",
        value: fp ? `${fp.width} x ${fp.height} px (${fp.megapixels} MP)` : "N/A",
      },
      {
        label: "Generated",
        value: `${new Date(data.timestamp).toISOString()}`,
      },
      {
        label: "Service",
        value: "AI Analysis Service (Generic Multimodal Layer)",
      },
      {
        label: "Security Audit",
        value: `${passedControls}/${totalControls} Controls · ${passedBoundaries}/${totalBoundaries} Negative Tests`,
      },
    ],
  });

  // 1. EXECUTIVE SUMMARY & FINAL ASSESSMENT
  pdf.addSectionHeading(
    "1. Executive Summary & Final Assessment",
    "Consolidated forensic classification, score semantics disclosure, and operational verification status.",
  );

  pdf.addKeyValueRows([
    { label: "Assessment Verdict", value: `${data.verdictLabel} (${res.verdict})` },
    { label: "AI-Likelihood Index", value: `${data.aiLikelihood}/100 — ${semanticsNote}` },
    {
      label: "Human Probability Estimate",
      value:
        data.humanLikelihood !== null
          ? `${data.humanLikelihood}/100`
          : "NOT REPORTED — uncalibrated heuristic index cannot be inverted as human probability",
    },
