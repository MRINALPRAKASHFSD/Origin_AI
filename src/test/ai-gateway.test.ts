import { describe, expect, it } from "vitest";
import { callAnalysisProvider, readAnalysisStream, splitSseBuffer } from "@/lib/ai-gateway";

function streamOf(...chunks: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  });
}

describe("AI gateway streaming", () => {
  it("parses SSE events split across chunks and flushes an unterminated final event", async () => {
    const body = streamOf(
      'data: {"type":"response.output_text.delta","delta":"hello "}\n\n',
      'data: {"type":"response.output_text.delta","delta":"world"}',
    );

    await expect(readAnalysisStream(body, new AbortController().signal)).resolves.toBe(
      "hello world",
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
});
