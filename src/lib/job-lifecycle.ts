import type { AnalysisJobStatus } from "./assets";

const transitions: Record<AnalysisJobStatus, readonly AnalysisJobStatus[]> = {
  created: ["uploading", "queued", "failed", "cancelled"],
  uploading: ["uploaded", "failed", "cancelled"],
  uploaded: ["queued", "failed", "cancelled"],
  queued: ["processing", "failed", "cancelled"],
  processing: ["completed", "completed_with_limitations", "failed", "cancelled"],
  completed: [],
  completed_with_limitations: [],
  failed: ["queued", "cancelled"],
  cancelled: [],
};

export function canTransitionJobStatus(from: AnalysisJobStatus, to: AnalysisJobStatus): boolean {
  return transitions[from].includes(to);
}

export function assertJobTransition(from: AnalysisJobStatus, to: AnalysisJobStatus): void {
  if (!canTransitionJobStatus(from, to))
    throw new Error(`Invalid analysis job transition: ${from} -> ${to}`);
}
