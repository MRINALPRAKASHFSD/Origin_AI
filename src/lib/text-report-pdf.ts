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

  pdf.addSectionHeading("1. Executive Summary & Text Statistics");
  pdf.addKeyValueRows([
    { label: "Verdict", value: `${data.verdictLabel} (${data.verdict})` },
    {
      label: "AI / Human Estimate",
      value: `${data.aiLikelihood}% AI · ${data.humanLikelihood}% Human`,
    },
    { label: "Confidence", value: data.confidence.toUpperCase() },
    {
      label: "Concatenation Concordance",
      value: data.segmentMetrics.reconstructionMatches
        ? "100% Verbatim Match"
        : "Character drift detected",
    },
    { label: "Summary", value: data.summary },
  ]);

  if (data.signals.length > 0) {
    pdf.addSectionHeading("2. Observed Linguistic Signals");
    pdf.addTable(
      [
        { header: "Signal", width: 150, bold: true },
        { header: "Direction", width: 84, mono: true },
        { header: "Explanation", width: 290 },
      ],
      data.signals.map((s) => [s.name, s.direction.toUpperCase(), s.explanation]),
    );
  }

  pdf.addSectionHeading(
    "3. Security Verification Matrix",
    `${passedControls}/${data.securityControls.length} controls verified.`,
  );
  pdf.addTable(
    [
      { header: "Category & Control", width: 140 },
      { header: "Test Performed", width: 140 },
      { header: "Expected & Actual Result", width: 184 },
      { header: "Status", width: 60, isStatus: true },
    ],
    data.securityControls.map((sc) => [
      [
        { text: sc.category, bold: true },
        { text: sc.control, muted: true },
      ],
      sc.testPerformed,
      [
        { text: `Expected: ${sc.expectedResult}`, muted: true },
        { text: `Actual: ${sc.actualResult}` },
      ],
      sc.status,
    ]),
    { fontSize: 7.6 },
  );

  pdf.addSectionHeading("4. Negative Testing & Failure Boundaries");
  pdf.addTable(
    [
      { header: "Scenario", width: 134, bold: true },
      { header: "Observed Runtime Behavior", width: 162 },
      { header: "Security Impact", width: 174 },
      { header: "Status", width: 54, isStatus: true },
    ],
    data.failureBoundaries.map((fb) => [
      fb.scenario,
      `${fb.actualBehavior} (${fb.userFacingBehavior})`,
      fb.securityImpact,
      fb.status,
    ]),
    { fontSize: 7.5 },
  );

  pdf.addCalloutBox(
    "Forensic & Academic Notice",
    "Text-based AI origin detection relies on probabilistic stylometric modeling and should never serve as the sole criterion for disciplinary or academic determinations.",
  );

  return pdf.finalizeBytes({
    brandName: BRAND.name,
    scanId: data.scanId,
    shortLabel: "TEXT VERIFICATION REPORT",
  });
}
