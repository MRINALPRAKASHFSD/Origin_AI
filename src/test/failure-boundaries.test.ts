import { describe, expect, it } from "vitest";
import { validateText } from "@/lib/analysis";
import { parseAnalysisJson, InvalidAnalysisResultError } from "@/lib/analysis.validation";
import { AnalysisProviderError, readAnalysisStream } from "@/lib/ai-gateway";
import { ownsScan, sha256 } from "@/lib/scans.server";

describe("Task 8: Failure boundaries and zero-leakage validation", () => {
  it("rejects empty and undersized text (< 200 chars)", () => {
    expect(validateText("")).toBe(
      "Please provide at least 200 characters for a meaningful analysis.",
    );
    expect(validateText("too short")).toBe(
      "Please provide at least 200 characters for a meaningful analysis.",
    );
  });

  it("rejects oversized text (> 20,000 chars)", () => {
    const oversized = "a".repeat(20001);
    expect(validateText(oversized)).toBe("Text is limited to 20,000 characters per scan.");
  });

  it("handles malformed provider responses cleanly without exposing raw strings", () => {
    const malformedJson = "{ unquoted_key: invalid_json }}}";
    expect(() => parseAnalysisJson(malformedJson, "a".repeat(200))).toThrow(
      InvalidAnalysisResultError,
    );
  });

  it("handles provider timeout without leaking internals", async () => {
    const controller = new AbortController();
    controller.abort();
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode("data: {}\n\n"));
        c.close();
      },
    });

    await expect(readAnalysisStream(stream, controller.signal)).rejects.toMatchObject({
      kind: "timeout",
      name: "AnalysisProviderError",
      message: "The analysis service could not produce a valid result.",
    });
  });

  it("handles provider error events cleanly", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode('data: {"type":"error"}\n\n'));
        c.close();
      },
    });

    await expect(readAnalysisStream(stream, new AbortController().signal)).rejects.toMatchObject({
      kind: "stream",
      name: "AnalysisProviderError",
      message: "The analysis service could not produce a valid result.",
    });
  });

  it("authorizes unauthenticated guest scans only with matching guestToken", async () => {
    const guestToken = "11111111-1111-4111-8111-111111111111";
    const guestTokenHash = await sha256(`guest:${guestToken}`);
    const row = { user_id: null, guest_token_hash: guestTokenHash };

    // Valid guest session matches
    expect(await ownsScan(row, null, guestToken)).toBe(true);

    // Mismatched guest session denied
    expect(await ownsScan(row, null, "22222222-2222-4222-8222-222222222222")).toBe(false);

    // Missing guest token denied
    expect(await ownsScan(row, null, null)).toBe(false);
  });

  it("authorizes authenticated scans strictly to owner", async () => {
    const ownerId = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
    const attackerId = "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb";
    const row = { user_id: ownerId, guest_token_hash: null };

    // Owner allowed
    expect(await ownsScan(row, ownerId, null)).toBe(true);

    // Cross-user denied
    expect(await ownsScan(row, attackerId, null)).toBe(false);

    // Anonymous guest access to authenticated scan denied
    expect(await ownsScan(row, null, "11111111-1111-4111-8111-111111111111")).toBe(false);
  });
});
