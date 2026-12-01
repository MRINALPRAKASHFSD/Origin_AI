import zlib from "node:zlib";
import { PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  VERIFIED_IMAGE_FAILURE_BOUNDARIES,
  VERIFIED_IMAGE_SECURITY_CONTROLS,
} from "@/lib/image-verification-report";
import { buildMarkdownReport, buildPdfReport } from "@/lib/report";
import type { ImageAnalysisResult } from "@/lib/image-analysis";
import type { AnalysisResult } from "@/lib/analysis";

/**
 * Extracts literal PDF text strings `( ... )` from decompressed PDF page content streams
 * so tests verify actual rendered PDF page text rather than source arrays.
 */
async function extractPdfTextFromBytes(pdfBytes: Uint8Array): Promise<{
  pageCount: number;
  fullText: string;
  pageTexts: string[];
}> {
  const doc = await PDFDocument.load(pdfBytes);
  const pages = doc.getPages();
  const pageTexts: string[] = [];

  for (const page of pages) {
    const { Contents } = page.node.normalizedEntries();
    const refs = Array.isArray(Contents)
      ? Contents
      : Contents && "asArray" in Contents
        ? (Contents as { asArray(): unknown[] }).asArray()
        : [Contents];

    let streamStr = "";
    for (const ref of refs) {
      const obj = doc.context.lookup(ref as never);
      if (obj instanceof PDFRawStream) {
        const raw = obj.contents;
        const filter = obj.dict.get(PDFName.of("Filter"));
        const decoded =
          filter && String(filter).includes("FlateDecode")
            ? zlib.inflateSync(Buffer.from(raw))
            : Buffer.from(raw);
        streamStr += decoded.toString("latin1") + "\n";
      }
    }

    // Collect rendered PDF string operands (`Tj` / `TJ` hex/literal tokens)
    const tokens: string[] = [];
    const hexRegex = /<([0-9A-Fa-f]+)>\s*Tj/g;
    let m: RegExpExecArray | null;
    while ((m = hexRegex.exec(streamStr)) !== null) {
      tokens.push(Buffer.from(m[1]!, "hex").toString("latin1"));
    }
    const litRegex = /\(([^()]*)\)\s*Tj/g;
    while ((m = litRegex.exec(streamStr)) !== null) {
      tokens.push(m[1]!.replace(/\\([()\\])/g, "$1"));
    }
    pageTexts.push(tokens.join(" "));
  }

  return {
    pageCount: pages.length,
    fullText: pageTexts.join("\n"),
    pageTexts,
  };
}

