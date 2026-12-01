import { BRAND } from "./brand";
import { PdfReportComposer } from "./pdf-composer";
import type { VerificationReportData } from "./verification-report";

/**
 * Generates a structured PDF verification report for persisted text scans.
 */
export async function buildTextVerificationPdf(data: VerificationReportData): Promise<Uint8Array> {
  const pdf = await PdfReportComposer.create({
    title: `${BRAND.name} Text Verification Report (${data.scanId})`,
    subject: "Stylometric Verification & Security Matrix Report",
    createdAt: data.timestamp,
  });

  const passedControls = data.securityControls.filter((c) => c.status === "PASS").length;
  const passedBoundaries = data.failureBoundaries.filter((b) => b.status === "PASS").length;

  pdf.addCoverHeader({
    brandName: BRAND.name,
    reportTitle: "Text Forensic Verification & Security Audit Report",
    subtitle:
      "Stylometric signal analysis, segment reconstruction check, and security verification.",
    scanId: data.scanId,
    verdictLabel: data.verdictLabel,
    confidence: data.confidence,
    aiLikelihood: data.aiLikelihood,
    scoreSemanticsNote: "Uncalibrated heuristic estimate",
    metadataItems: [
      { label: "Word Count", value: `${data.stats.words.toLocaleString()} words` },
      { label: "Characters", value: `${data.stats.characters.toLocaleString()} chars` },
      { label: "Generated", value: new Date(data.timestamp).toISOString() },
      {
        label: "Security Audit",
        value: `${passedControls}/${data.securityControls.length} Controls · ${passedBoundaries}/${data.failureBoundaries.length} Boundaries`,
      },
    ],
  });

