import { VERDICT_LABEL, type AnalysisResult } from "./analysis";
import { BRAND } from "./brand";

export function buildMarkdownReport(s: {
  id: string;
  created_at: string;
  model: string;
  input_text: string;
  result: AnalysisResult;
}) {
  const r = s.result;
  return [
    `# ${BRAND.name} analysis report`,
    ``,
    `- Report ID: ${s.id}`,
    `- Analyzed: ${new Date(s.created_at).toISOString()}`,
    `- Model: ${s.model}`,
    ``,
    `## Assessment: ${VERDICT_LABEL[r.verdict]}`,
    `- AI-likelihood estimate: ${r.ai_likelihood}/100 (model estimate, not calibrated)`,
    `- Confidence: ${r.confidence}`,
    ``,
    r.summary,
    ``,
    `## Signals`,
    ...r.signals.map((x) => `- [${x.direction}] **${x.name}** — ${x.explanation}`),
    ``,
    `## Passages`,
    ...r.segments.map((x) => `- (${x.assessment}) "${x.text.trim()}" — ${x.reason}`),
    ``,
    `## Limitations`,
    ...r.limitations.map((l) => `- ${l}`),
    `- The absence of AI indicators is not proof of human authorship.`,
    ``,
    `## Submitted text`,
    s.input_text,
    ``,
  ].join("\n");
}
