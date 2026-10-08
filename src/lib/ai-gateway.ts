export const PROVIDER_TIMEOUT_MS = 45_000;
export const MAX_PROVIDER_RESPONSE_BYTES = 128 * 1024;

export type ProviderErrorKind = "timeout" | "http" | "stream" | "incomplete";

export class AnalysisProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    readonly status?: number,
  ) {
    super("The analysis service could not produce a valid result.");
    this.name = "AnalysisProviderError";
  }
}

function parseSseBlock(block: string): string[] {
  const dataLines = block
    .split(/\r\n|\n|\r/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim());
  return dataLines.length > 0 ? [dataLines.join("\n")] : [];
}

export function splitSseBuffer(
  buffer: string,
  flush = false,
): { payloads: string[]; remainder: string } {
  const payloads: string[] = [];
  let remainder = buffer;
  for (;;) {
    const delimiter = /\r\n\r\n|\n\n|\r\r/.exec(remainder);
    if (!delimiter || delimiter.index === undefined) break;
    payloads.push(...parseSseBlock(remainder.slice(0, delimiter.index)));
    remainder = remainder.slice(delimiter.index + delimiter[0].length);
  }
  if (flush && remainder.trim()) {
    payloads.push(...parseSseBlock(remainder));
    remainder = "";
  }
  return { payloads, remainder };
}

export async function readAnalysisStream(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  maxBytes = MAX_PROVIDER_RESPONSE_BYTES,
): Promise<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let output = "";
  let receivedBytes = 0;

  const consume = (payload: string) => {
    if (!payload || payload === "[DONE]") return;
    let event: { type?: unknown; delta?: unknown };
    try {
      event = JSON.parse(payload) as { type?: unknown; delta?: unknown };
    } catch {
      throw new AnalysisProviderError("stream");
    }
    if (event.type === "response.output_text.delta") {
      if (typeof event.delta !== "string") throw new AnalysisProviderError("stream");
      output += event.delta;
      if (new TextEncoder().encode(output).byteLength > maxBytes)
        throw new AnalysisProviderError("stream");
    } else if (
      event.type === "response.refusal.delta" ||
      event.type === "response.failed" ||
      event.type === "error"
    ) {
      throw new AnalysisProviderError("stream");
    }
  };

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (signal.aborted) throw new AnalysisProviderError("timeout");
      receivedBytes += value.byteLength;
      if (receivedBytes > maxBytes) throw new AnalysisProviderError("stream");
      buffer += decoder.decode(value, { stream: true });
      const split = splitSseBuffer(buffer);
      buffer = split.remainder;
      split.payloads.forEach(consume);
    }
    buffer += decoder.decode();
    const final = splitSseBuffer(buffer, true);
    final.payloads.forEach(consume);
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (error instanceof AnalysisProviderError) throw error;
    if (signal.aborted) throw new AnalysisProviderError("timeout");
    throw new AnalysisProviderError("stream");
  } finally {
    reader.releaseLock();
  }

  if (!output) throw new AnalysisProviderError("incomplete");
  return output;
}

export async function callAnalysisProvider(
  apiKey: string,
  requestBody: unknown,
  requestId: string,
  timeoutMs = PROVIDER_TIMEOUT_MS,
): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response: Response;
    try {
      const gatewayUrl =
        process.env["AI_GATEWAY_URL"] || "https://api.openai.com/v1/chat/completions";
      response = await fetch(gatewayUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          "X-API-Key": apiKey,
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) throw new AnalysisProviderError("timeout");
      console.error("AI gateway request failed", {
        requestId,
        error: error instanceof Error ? error.name : "unknown",
      });
      throw new AnalysisProviderError("http");
    }

    if (!response.ok) throw new AnalysisProviderError("http", response.status);
    if (!response.body) throw new AnalysisProviderError("stream", response.status);
    return await readAnalysisStream(response.body, controller.signal);
  } finally {
    clearTimeout(timeout);
  }
}
