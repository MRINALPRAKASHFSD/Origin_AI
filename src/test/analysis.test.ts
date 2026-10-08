import { describe, it, expect } from "vitest";
import { validateText } from "@/lib/analysis";

describe("validateText", () => {
  it("rejects text under 200 characters", () => {
    expect(validateText("a".repeat(199))).not.toBeNull();
  });
  it("accepts 200 characters", () => {
    expect(validateText("a".repeat(200))).toBeNull();
  });
  it("rejects text over 20000 characters", () => {
    expect(validateText("a".repeat(20001))).not.toBeNull();
  });
});
