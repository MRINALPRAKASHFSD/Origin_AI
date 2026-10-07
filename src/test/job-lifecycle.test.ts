import { describe, expect, it } from "vitest";
import { assertJobTransition, canTransitionJobStatus } from "@/lib/job-lifecycle";

describe("analysis job lifecycle", () => {
  it("allows the supported processing path", () => {
    expect(canTransitionJobStatus("queued", "processing")).toBe(true);
    expect(canTransitionJobStatus("processing", "completed")).toBe(true);
    expect(canTransitionJobStatus("processing", "completed_with_limitations")).toBe(true);
    expect(canTransitionJobStatus("failed", "queued")).toBe(true);
  });

  it("rejects terminal-state changes and invalid skips", () => {
    expect(canTransitionJobStatus("completed", "processing")).toBe(false);
    expect(canTransitionJobStatus("cancelled", "queued")).toBe(false);
    expect(() => assertJobTransition("queued", "completed")).toThrow(
      "Invalid analysis job transition",
    );
  });
});
