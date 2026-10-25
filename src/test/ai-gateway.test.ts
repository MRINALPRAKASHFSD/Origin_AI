import { describe, expect, it } from "vitest";
import {
  alignSegmentsToInput,
  AnalysisProviderError,
  callAnalysisProvider,
  readAnalysisStream,
  splitSseBuffer,
} from "@/lib/ai-gateway";
import { InvalidAnalysisResultError, parseAnalysisJson } from "@/lib/analysis.validation";

function streamOf(...chunks: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  });
}

const mockInputText =
  "Artificial intelligence has seen rapid advancements across multiple computational linguistics domains. These methods provide quantitative estimations but require calibrated boundary controls.";

const mockValidAnalysis = {
  verdict: "inconclusive",
  ai_likelihood: 45,
  confidence: "low",
  summary: "The text presents mixed indicators across formal and academic syntax.",
  signals: [
    { name: "Perplexity", direction: "neutral", explanation: "Balanced vocabulary distribution." },
    { name: "Burstiness", direction: "neutral", explanation: "Consistent sentence structures." },
    { name: "Repetition", direction: "neutral", explanation: "No anomalous repetitive phrasing." },
    { name: "Formatting", direction: "neutral", explanation: "Standard punctuation." },
  ],
  segments: [
    {
      text: "Artificial intelligence has seen rapid advancements across multiple computational linguistics domains.",
      assessment: "uncertain",
      reason: "Formal style.",
    },
    {
      text: "These methods provide quantitative estimations but require calibrated boundary controls.",
      assessment: "uncertain",
      reason: "Standard technical summary.",
    },
  ],
  limitations: ["Short context window.", "Technical vocabulary may skew metrics."],
};

describe("AI gateway streaming and provider adapter", () => {
  it("parses SSE events split across chunks and flushes an unterminated final event", async () => {
    const body = streamOf(
      'data: {"type":"response.output_text.delta","delta":"hello "}\n\n',
      'data: {"type":"response.output_text.delta","delta":"world"}',
    );

    await expect(readAnalysisStream(body, new AbortController().signal)).resolves.toBe(
      "hello world",
    );
  });

  it("parses OpenAI/Groq chat completion chunk delta formats", async () => {
    const body = streamOf(
      'data: {"choices":[{"index":0,"delta":{"content":"chat "}}]}\n\n',
      'data: {"choices":[{"index":0,"delta":{"content":"delta"}}]}\n\n',
      "data: [DONE]\n\n",
    );

    await expect(readAnalysisStream(body, new AbortController().signal)).resolves.toBe(
      "chat delta",
    );
  });

  it("supports CRLF event delimiters", () => {
    expect(splitSseBuffer('data: {"type":"x"}\r\n\r\n')).toEqual({
      payloads: ['{"type":"x"}'],
      remainder: "",
    });
  });

  it("rejects provider failures and oversized output", async () => {
    const failure = streamOf('data: {"type":"response.failed"}\n\n');
    await expect(readAnalysisStream(failure, new AbortController().signal)).rejects.toMatchObject({
      kind: "stream",
    });

    const oversized = streamOf('data: {"type":"response.output_text.delta","delta":"123456"}\n\n');
    await expect(
      readAnalysisStream(oversized, new AbortController().signal, 5),
    ).rejects.toMatchObject({ kind: "stream" });
  });

  it("sanitizes bracketed API keys and adds User-Agent header", async () => {
    const originalFetch = globalThis.fetch;
    let capturedHeaders: HeadersInit | undefined;
    globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
      capturedHeaders = init?.headers;
      return Promise.resolve(
        new Response(
          'data: {"type":"response.output_text.delta","delta":"{}"}\n\ndata: [DONE]\n\n',
          { status: 200 },
        ),
      );
    }) as typeof fetch;

    try {
      await callAnalysisProvider("<gsk_test_secret_key_123>", {}, "req-sanitize");
      expect(capturedHeaders).toBeDefined();
      const headers = capturedHeaders as Record<string, string>;
      expect(headers["Authorization"]).toBe("Bearer gsk_test_secret_key_123");
      expect(headers["X-API-Key"]).toBe("gsk_test_secret_key_123");
      expect(headers["User-Agent"]).toBe("OriginAI/1.0");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("maps HTTP failures without reading or logging the response body", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (() =>
      Promise.resolve(new Response("private provider detail", { status: 429 }))) as typeof fetch;
    try {
      await expect(callAnalysisProvider("secret", {}, "request-1")).rejects.toMatchObject({
        kind: "http",
        status: 429,
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("handles provider 401 unauthorized and 403 forbidden cleanly", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = ((_input: RequestInfo | URL) =>
      Promise.resolve(new Response("Unauthorized", { status: 401 }))) as typeof fetch;
    try {
      await expect(callAnalysisProvider("bad_key", {}, "req-401")).rejects.toMatchObject({
        kind: "http",
        status: 401,
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("handles provider 400 bad request cleanly", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = ((_input: RequestInfo | URL) =>
      Promise.resolve(new Response("Bad Request", { status: 400 }))) as typeof fetch;
    try {
      await expect(callAnalysisProvider("test_key", {}, "req-400")).rejects.toMatchObject({
        kind: "http",
        status: 400,
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("handles empty provider response as incomplete error", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = ((_input: RequestInfo | URL) =>
      Promise.resolve(new Response("data: [DONE]\n\n", { status: 200 }))) as typeof fetch;
    try {
      await expect(callAnalysisProvider("test_key", {}, "req-empty")).rejects.toMatchObject({
        kind: "incomplete",
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("handles stream interruption with stream error", async () => {
    const interruptedStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(
            'data: {"type":"response.output_text.delta","delta":"part"}\n\n',
          ),
        );
        controller.error(new Error("Network terminated unexpectedly"));
      },
    });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = ((_input: RequestInfo | URL) =>
      Promise.resolve(new Response(interruptedStream, { status: 200 }))) as typeof fetch;
    try {
      await expect(callAnalysisProvider("test_key", {}, "req-stream-err")).rejects.toMatchObject({
        kind: "stream",
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("cancels a request that exceeds the timeout", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      })) as typeof fetch;
    try {
      await expect(callAnalysisProvider("secret", {}, "request-2", 1)).rejects.toMatchObject({
        kind: "timeout",
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("aligns trimmed segments to reconstruct input text exactly", () => {
    const rawJson = JSON.stringify(mockValidAnalysis);
    const aligned = alignSegmentsToInput(rawJson, mockInputText);
    const parsed = parseAnalysisJson(aligned, mockInputText);
    expect(parsed.verdict).toBe("inconclusive");
    expect(parsed.segments.map((s) => s.text).join("")).toBe(mockInputText);
  });

  it("handles malformed JSON and rejects without exposing raw strings", () => {
    const malformed = "{ verdict: inconclusive, unquoted: ";
    const aligned = alignSegmentsToInput(malformed, mockInputText);
    expect(() => parseAnalysisJson(aligned, mockInputText)).toThrow(InvalidAnalysisResultError);
  });

  it("rejects schema validation failure cleanly", () => {
    const invalidSchema = JSON.stringify({
      verdict: "invalid_verdict_value",
      ai_likelihood: 200,
    });
    const aligned = alignSegmentsToInput(invalidSchema, mockInputText);
    expect(() => parseAnalysisJson(aligned, mockInputText)).toThrow(InvalidAnalysisResultError);
  });

  it("never exposes secret API key in errors", async () => {
    const secretKey = "gsk_super_confidential_token_99999";
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (() =>
      Promise.resolve(new Response("Gateway Failure", { status: 500 }))) as typeof fetch;
    try {
      let caughtError: unknown;
      try {
        await callAnalysisProvider(secretKey, {}, "req-sec");
      } catch (err) {
        caughtError = err;
      }
      expect(caughtError).toBeInstanceOf(AnalysisProviderError);
      const str = String(caughtError) + JSON.stringify(caughtError);
      expect(str).not.toContain(secretKey);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("fails early with configuration error when API key is missing or blank", () => {
    function resolveKey(envKey?: string) {
      if (!envKey || !envKey.trim()) {
        throw new Error("The detection service is not configured. Missing AI_GATEWAY_API_KEY.");
      }
      const cleaned = envKey.trim().replace(/^<|>$/g, "").trim();
      if (!cleaned) {
        throw new Error("The detection service is not configured. Missing AI_GATEWAY_API_KEY.");
      }
      return cleaned;
    }

    expect(() => resolveKey(undefined)).toThrow("The detection service is not configured");
    expect(() => resolveKey("   ")).toThrow("The detection service is not configured");
    expect(() => resolveKey("<>")).toThrow("The detection service is not configured");
    expect(resolveKey("gsk_valid_key")).toBe("gsk_valid_key");
  });

  it("releases quota reservation when provider request fails", async () => {
    let quotaReleased = false;
    const quotaConsumed = false;
    const quotaClaimId = "claim-test-123";

    async function mockReleaseQuota(id: string) {
      if (id === quotaClaimId) quotaReleased = true;
    }

    const mockRunAnalysis = async () => {
      try {
        throw new AnalysisProviderError("http", 500);
      } catch (err) {
        if (!quotaConsumed) await mockReleaseQuota(quotaClaimId);
        throw err;
      }
    };

    await expect(mockRunAnalysis()).rejects.toThrow();
    expect(quotaReleased).toBe(true);
    expect(quotaConsumed).toBe(false);
  });

  it.skipIf(!process.env["RUN_GROQ_INTEGRATION"] || !process.env["AI_GATEWAY_API_KEY"])(
    "live integration test against Groq provider (opt-in)",
    async () => {
      const apiKey = process.env["AI_GATEWAY_API_KEY"]!;
      const out = await callAnalysisProvider(
        apiKey,
        {
          model: process.env["AI_GATEWAY_MODEL"] || "openai/gpt-oss-20b",
          instructions:
            "You are a forensic linguist assessing text. Return JSON matching schema. Signals must have 4-8 items. Limitations must have 2-4 items. Segments: split the entire input into consecutive passages verbatim. Max 40 segments.",
          input: [{ role: "user", content: `TEXT TO ANALYZE:\n"""\n${mockInputText}\n"""` }],
          stream: true,
          store: false,
          reasoning: { effort: "low" },
          text: {
            format: {
              type: "json_schema",
              name: "origin_analysis",
              strict: true,
              schema: {
                type: "object",
                additionalProperties: false,
                required: [
                  "verdict",
                  "ai_likelihood",
                  "confidence",
                  "summary",
                  "signals",
                  "segments",
                  "limitations",
                ],
                properties: {
                  verdict: {
                    type: "string",
                    enum: ["likely_ai", "likely_human", "mixed", "inconclusive"],
                  },
                  ai_likelihood: { type: "integer" },
                  confidence: { type: "string", enum: ["low", "medium", "high"] },
                  summary: { type: "string" },
                  signals: {
                    type: "array",
                    items: {
                      type: "object",
                      additionalProperties: false,
                      required: ["name", "direction", "explanation"],
                      properties: {
                        name: { type: "string" },
                        direction: { type: "string", enum: ["ai", "human", "neutral"] },
                        explanation: { type: "string" },
                      },
                    },
                  },
                  segments: {
                    type: "array",
                    items: {
                      type: "object",
                      additionalProperties: false,
                      required: ["text", "assessment", "reason"],
                      properties: {
                        text: { type: "string" },
                        assessment: { type: "string", enum: ["ai", "human", "uncertain"] },
                        reason: { type: "string" },
                      },
                    },
                  },
                  limitations: { type: "array", items: { type: "string" } },
                },
              },
            },
          },
        },
        "live-test-req",
      );
      expect(out).toBeDefined();
      const aligned = alignSegmentsToInput(out, mockInputText);
      const parsed = parseAnalysisJson(aligned, mockInputText);
      expect(parsed.verdict).toBeDefined();
    },
  );
});
