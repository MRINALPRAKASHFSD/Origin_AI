import { describe, expect, it } from "vitest";
import { isAssetRetentionActive } from "@/lib/assets";

describe("asset retention", () => {
  it("accepts active retention and rejects expired or malformed timestamps", () => {
    const now = Date.parse("2026-01-01T00:00:00.000Z");
    expect(isAssetRetentionActive("2026-01-01T00:00:01.000Z", now)).toBe(true);
    expect(isAssetRetentionActive("2025-12-31T23:59:59.000Z", now)).toBe(false);
    expect(isAssetRetentionActive("not-a-date", now)).toBe(false);
  });
});
