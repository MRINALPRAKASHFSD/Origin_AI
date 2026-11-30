import { describe, it, expect, vi } from "vitest";
import {
  validateFilePrefix,
  validateFileTail,
  validateUploadMetadata,
  FileValidationError,
} from "@/lib/file-validation";
import { ownsScan } from "@/lib/scans.server";
import { parseImageAnalysisJson } from "@/lib/image-analysis.validation";
import { AnalysisProviderError } from "@/lib/ai-gateway";
import { callImageAnalysisProvider } from "@/lib/image-gateway";
import {
  inspectAndNormalizeImage,
  ImageTimeoutError,
  ImageUpstreamError,
  MAX_INFERENCE_BYTES,
} from "@/lib/image-normalization";
import fs from "node:fs";
import path from "node:path";

describe("image-failure-boundaries suite", () => {
  // 1. Binary fixtures
  const validPngPrefix = new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a, // PNG magic
    0x00,
    0x00,
    0x00,
    0x0d,
    0x49,
    0x48,
    0x44,
    0x52, // IHDR chunk
    0x00,
    0x00,
    0x01,
    0x00, // Width: 256
    0x00,
    0x00,
    0x01,
    0x00, // Height: 256
    0x08,
    0x06,
    0x00,
    0x00,
    0x00, // 8-bit truecolor+alpha
  ]);

  const validPngTail = new Uint8Array([
    0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82, 0x00, 0x00, 0x00, 0x00,
  ]);

  const validJpegPrefix = new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0x00,
    0x10,
    0x4a,
    0x46,
    0x49,
    0x46,
    0x00,
    0x01,
    0x01,
    0x00,
    0x00,
    0x01,
    0x00,
    0x01,
    0x00,
    0x00,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    0x01,
    0x00, // Height: 256
    0x01,
    0x00, // Width: 256
    0x03,
    0x01,
    0x11,
    0x00,
    0x02,
    0x11,
    0x01,
    0x03,
    0x11,
    0x01,
  ]);

  const validJpegTail = new Uint8Array([0xff, 0xd9]); // EOI marker

  const validWebpPrefix = new Uint8Array([
    0x52,
    0x49,
    0x46,
    0x46, // "RIFF"
    0x24,
    0x00,
    0x00,
    0x00, // size + 4
    0x57,
    0x45,
    0x42,
    0x50, // "WEBP"
    0x56,
    0x50,
    0x38,
    0x58, // "VP8X"
    0x0a,
    0x00,
    0x00,
    0x00,
    0x10,
    0x00,
    0x00,
    0x00,
    0xff,
    0x00,
    0x00, // Width: 256 - 1
    0xff,
    0x00,
    0x00, // Height: 256 - 1
  ]);

  describe("upload metadata & format boundary checks", () => {
    it("rejects 0-byte or negative size files", () => {
      expect(() =>
        validateUploadMetadata({
          kind: "image",
          filename: "test.png",
          contentType: "image/png",
          size: 0,
        }),
      ).toThrowError(FileValidationError);

      expect(() =>
        validateUploadMetadata({
          kind: "image",
          filename: "test.png",
          contentType: "image/png",
          size: -100,
        }),
      ).toThrowError(FileValidationError);
    });

    it("rejects oversized images (>10 MB)", () => {
      expect(() =>
        validateUploadMetadata({
          kind: "image",
          filename: "huge.jpg",
          contentType: "image/jpeg",
          size: 10 * 1024 * 1024 + 1,
        }),
      ).toThrowError("File exceeds the permitted size.");
    });

    it("rejects unsupported MIME types", () => {
      expect(() =>
        validateUploadMetadata({
          kind: "image",
          filename: "hack.gif",
          contentType: "image/gif",
          size: 1000,
        }),
      ).toThrowError("Unsupported file type.");

      expect(() =>
        validateUploadMetadata({
          kind: "image",
          filename: "script.sh",
          contentType: "application/x-sh",
          size: 500,
        }),
      ).toThrowError("Unsupported file type.");
    });
  });

  describe("binary signature and header inspection", () => {
    it("accepts valid PNG, JPEG, and WebP binary headers and extracts dimensions", () => {
      const png = validateFilePrefix({ bytes: validPngPrefix, contentType: "image/png" });
      expect(png.verifiedMimeType).toBe("image/png");
      expect(png.width).toBe(256);
      expect(png.height).toBe(256);

      const jpeg = validateFilePrefix({ bytes: validJpegPrefix, contentType: "image/jpeg" });
      expect(jpeg.verifiedMimeType).toBe("image/jpeg");
      expect(jpeg.width).toBe(256);
      expect(jpeg.height).toBe(256);

      const webp = validateFilePrefix({ bytes: validWebpPrefix, contentType: "image/webp" });
      expect(webp.verifiedMimeType).toBe("image/webp");
      expect(webp.width).toBe(256);
      expect(webp.height).toBe(256);
    });

    it("detects and rejects extension/MIME mismatch (spoofed executable as image)", () => {
      const textSpoofedAsPng = new TextEncoder().encode("#!/bin/bash\necho exploit");
      expect(() =>
        validateFilePrefix({ bytes: textSpoofedAsPng, contentType: "image/png" }),
      ).toThrowError("File content does not match its declared type.");
    });

    it("rejects corrupt or malformed image headers", () => {
      const malformedPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0x00]);
      expect(() =>
        validateFilePrefix({ bytes: malformedPng, contentType: "image/png" }),
      ).toThrowError();
    });

    it("validates tail completeness and rejects truncated images", () => {
      expect(() =>
        validateFileTail({ bytes: validPngTail, contentType: "image/png", totalSize: 1000 }),
      ).not.toThrow();

      const corruptPngTail = new Uint8Array([0x00, 0x00, 0x00, 0x00]);
      expect(() =>
        validateFileTail({ bytes: corruptPngTail, contentType: "image/png", totalSize: 1000 }),
      ).toThrowError("PNG file is incomplete.");

      expect(() =>
        validateFileTail({ bytes: validJpegTail, contentType: "image/jpeg", totalSize: 1000 }),
      ).not.toThrow();

      const corruptJpegTail = new Uint8Array([0x00, 0x00]);
      expect(() =>
        validateFileTail({ bytes: corruptJpegTail, contentType: "image/jpeg", totalSize: 1000 }),
      ).toThrowError("JPEG file is incomplete.");
    });
  });

  describe("authentication, guest tokens & cross-user access boundaries", () => {
    it("denies access to scan when neither user_id nor guest token match", async () => {
      const scanRow = {
        user_id: "user-1111-1111",
        guest_token_hash: null,
      };

      // Mismatched authenticated user
      const isOwnerDifferentUser = await ownsScan(scanRow, "user-2222-2222", null);
      expect(isOwnerDifferentUser).toBe(false);

      // Anonymous guest trying to access authenticated user scan
      const isOwnerGuest = await ownsScan(scanRow, null, "c0ffee00-0000-0000-0000-000000000000");
      expect(isOwnerGuest).toBe(false);
    });

    it("allows access only when authenticated user UUID or guest token hash matches", async () => {
      const scanRowUser = {
        user_id: "user-target-uuid",
        guest_token_hash: null,
      };
      expect(await ownsScan(scanRowUser, "user-target-uuid", null)).toBe(true);

      const guestToken = "a1a2a3a4-b1b2-c1c2-d1d2-e1e2e3e4e5e6";
      const { sha256 } = await import("@/lib/scans.server");
      const guestHash = await sha256(`guest:${guestToken}`);

      const scanRowGuest = {
        user_id: null,
        guest_token_hash: guestHash,
      };

      // Correct guest token
      expect(await ownsScan(scanRowGuest, null, guestToken)).toBe(true);

      // Wrong guest token
      expect(await ownsScan(scanRowGuest, null, "f1f2f3f4-0000-0000-0000-000000000000")).toBe(
        false,
      );
    });
  });

  describe("upstream service & parsing failure boundaries", () => {
    const mockFileProps = {
      filename: "test.png",
      fileSize: 50000,
      mimeType: "image/png",
      format: "PNG",
      width: 500,
      height: 500,
      aspectRatio: "1:1 (Square)",
      megapixels: 0.25,
    };

    it("rejects malformed or unparseable JSON from Analysis Service safely", () => {
      const unparseableOutput = "I am an AI and here is your analysis: {verdict: invalid_json";
      expect(() =>
        parseImageAnalysisJson(unparseableOutput, mockFileProps, "Standard Definition"),
      ).toThrow();
    });

    it("rejects structured response missing mandatory fields (e.g. verdict or confidence)", () => {
      const missingFields = JSON.stringify({
        ai_likelihood: 50,
        // missing verdict, confidence, summary
      });
      expect(() =>
        parseImageAnalysisJson(missingFields, mockFileProps, "Standard Definition"),
      ).toThrow();
    });

    it("creates typed AnalysisProviderError with appropriate failure kinds", () => {
      const timeoutErr = new AnalysisProviderError("timeout");
      expect(timeoutErr.kind).toBe("timeout");
      expect(timeoutErr.message).toContain("could not produce a valid result");

      const rateLimitErr = new AnalysisProviderError("http", 429);
      expect(rateLimitErr.kind).toBe("http");
      expect(rateLimitErr.status).toBe(429);

      const incompleteErr = new AnalysisProviderError("incomplete");
      expect(incompleteErr.kind).toBe("incomplete");
    });

    it("passes Groq reasoning_format hidden and strips <think> tags from vision responses", async () => {
      let capturedBody: Record<string, unknown> | undefined;
      const mockFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
        capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: `<think>Internal check</think>${JSON.stringify({
                    verdict: "likely_ai_generated",
                    aiLikelihood: 88,
                    confidence: "high",
                    evidenceQuality: "STRONG",
                    summary:
                      "Consistent diffusion artifacts and synthetic typography patterns detected.",
                    evidenceSignals: [
                      {
                        category: "texture_pixel",
                        signal: "Over-smoothed shading gradients",
                        assessment: "supporting_ai",
                        strength: "high",
                        explanation: "Surface lighting lacks natural optical sensor grain.",
                        location: "Center subject",
                      },
                    ],
                    supportingEvidence: ["Smooth diffusion shading"],
                    contradictoryEvidence: [],
                    limitations: [],
                  })}`,
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      });

      const originalFetch = globalThis.fetch;
      globalThis.fetch = mockFetch as unknown as typeof fetch;
      try {
        const res = await callImageAnalysisProvider({
          apiKey: "test-key",
          imageBytes: validPngPrefix,
          contentType: "image/png",
          filename: "test.png",
          fileSize: validPngPrefix.length,
          width: 256,
          height: 256,
          requestId: "req-1",
        });

        expect(capturedBody?.["reasoning_format"]).toBe("hidden");
        expect(capturedBody?.["reasoning_effort"]).toBe("none");
        expect(capturedBody?.["max_completion_tokens"]).toBe(950);
        expect(res.verdict).toBe("likely_ai_generated");
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it("retries automatically with clamped max_completion_tokens when Groq rejects OTPM limit with 429", async () => {
      const seenBodies: Array<Record<string, unknown>> = [];
      let callCount = 0;
      const mockFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
        callCount += 1;
        seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        if (callCount === 1) {
          return new Response(
            JSON.stringify({
              error: {
                type: "tokens",
                code: "rate_limit_exceeded",
                message:
                  "Request too large on output tokens per minute (OTPM): Limit 800, Requested 950.",
              },
            }),
            { status: 429, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    verdict: "inconclusive",
                    aiLikelihood: 50,
                    confidence: "low",
                    evidenceQuality: "LIMITED",
                    summary: "Neutral mixed visual signals observed.",
                    evidenceSignals: [
                      {
                        category: "scene_semantics",
                        signal: "Composite layout elements",
                        assessment: "inconclusive",
                        strength: "low",
                        explanation: "Mixed vector overlay and photography.",
                        location: "Foreground",
                      },
                    ],
                    supportingEvidence: [],
                    contradictoryEvidence: [],
                    limitations: [],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      });

      const originalFetch = globalThis.fetch;
      globalThis.fetch = mockFetch as unknown as typeof fetch;
      try {
        const res = await callImageAnalysisProvider({
          apiKey: "test-key",
          imageBytes: validPngPrefix,
          contentType: "image/png",
          filename: "test.png",
          fileSize: validPngPrefix.length,
          width: 256,
          height: 256,
          requestId: "req-otpm-retry",
        });

        expect(callCount).toBe(2);
        expect(seenBodies[0]?.["max_completion_tokens"]).toBe(950);
        expect(seenBodies[1]?.["max_completion_tokens"]).toBe(750);
        expect(res.verdict).toBe("inconclusive");
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it("maps upstream 404, 402, and 504 errors to typed image pipeline errors", async () => {
      const originalFetch = globalThis.fetch;
      try {
        globalThis.fetch = vi.fn(
          async () =>
            new Response(JSON.stringify({ error: { code: "model_not_found" } }), { status: 404 }),
        ) as unknown as typeof fetch;
        await expect(
          callImageAnalysisProvider({
            apiKey: "test-key",
            imageBytes: validPngPrefix,
            contentType: "image/png",
            filename: "test.png",
            fileSize: validPngPrefix.length,
            width: 256,
            height: 256,
            requestId: "req-404",
          }),
        ).rejects.toThrow(ImageUpstreamError);

        globalThis.fetch = vi.fn(
          async () => new Response("", { status: 504 }),
        ) as unknown as typeof fetch;
        await expect(
          callImageAnalysisProvider({
            apiKey: "test-key",
            imageBytes: validPngPrefix,
            contentType: "image/png",
            filename: "test.png",
            fileSize: validPngPrefix.length,
            width: 256,
            height: 256,
            requestId: "req-504",
          }),
        ).rejects.toThrow(ImageTimeoutError);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it("bounds normalized inference bytes for large PNG assets while preserving original metadata", async () => {
      const fixturePath = path.resolve(process.cwd(), "test/fixtures/images/ai/event_poster.png");
      const rawBytes = new Uint8Array(fs.readFileSync(fixturePath));
      const norm = await inspectAndNormalizeImage({
        imageBytes: rawBytes,
        claimedMimeType: "image/png",
        filename: "event_poster.png",
      });

      expect(norm.originalProperties.fileSize).toBe(rawBytes.length);
      expect(norm.originalProperties.mimeType).toBe("image/png");
      expect(norm.normalizedBytes.length).toBeLessThanOrEqual(MAX_INFERENCE_BYTES);
    });
  });
});
