import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

export const PAGE_WIDTH = 612; // US Letter width in pt
export const PAGE_HEIGHT = 792; // US Letter height in pt
export const PAGE_MARGIN = 44;
export const CONTENT_WIDTH = PAGE_WIDTH - PAGE_MARGIN * 2; // 524 pt
export const TOP_BODY_Y = PAGE_HEIGHT - 54;
export const FOOTER_SAFE_Y = 52;

const COLORS = {
  ink: rgb(0.09, 0.1, 0.12),
  muted: rgb(0.36, 0.39, 0.43),
  lightMuted: rgb(0.55, 0.58, 0.62),
  border: rgb(0.84, 0.86, 0.89),
  surface: rgb(0.96, 0.97, 0.98),
  headerBg: rgb(0.09, 0.1, 0.12),
  headerText: rgb(0.97, 0.98, 0.98),
  limeAccent: rgb(0.68, 0.84, 0.08),
  tableHeaderBg: rgb(0.93, 0.94, 0.96),
  zebraBg: rgb(0.985, 0.987, 0.99),
  passBg: rgb(0.91, 0.98, 0.94),
  passText: rgb(0.03, 0.44, 0.28),
  failBg: rgb(0.99, 0.92, 0.92),
  failText: rgb(0.7, 0.12, 0.14),
  warnBg: rgb(0.99, 0.96, 0.89),
  warnText: rgb(0.66, 0.38, 0.04),
};

const WINANSI_MAP: Record<string, string> = {
  "\u2018": "'",
  "\u2019": "'",
  "\u201C": '"',
  "\u201D": '"',
  "\u2013": "-",
  "\u2014": "--",
  "\u2026": "...",
  "\u2022": "-",
  "\u2265": ">=",
  "\u2264": "<=",
  "\u2248": "~",
  "\u2192": "->",
  "\u2190": "<-",
  "\u2713": "[PASS]",
  "\u2714": "[PASS]",
  "\u2715": "[FAIL]",
  "\u03BC": "mu",
  "\u03C3": "sigma",
  "\u00A0": " ",
  "\u200B": "",
};

/**
 * Replaces Unicode characters outside WinAnsi with ASCII-safe equivalents
 * so StandardFonts never throw encoding errors on filenames or LLM text.
 */
export function sanitizePdfText(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  const str = String(raw);
  let out = "";
  for (const ch of str) {
    if (ch in WINANSI_MAP) {
      out += WINANSI_MAP[ch];
      continue;
    }
    const code = ch.charCodeAt(0);
    if (ch === "\n" || ch === "\r" || ch === "\t") {
      out += ch === "\t" ? "  " : ch;
    } else if (code >= 0x20 && code <= 0xff) {
      out += ch;
    } else {
      out += "?";
    }
  }
  return out.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

export interface CellSegment {
  text: string;
  bold?: boolean;
  mono?: boolean;
  muted?: boolean;
}

export type TableCellInput = string | CellSegment[];

export interface PdfTableColumn {
  header: string;
  width: number;
  mono?: boolean;
  bold?: boolean;
  isStatus?: boolean;
}

interface WrappedCellLine {
  text: string;
  bold: boolean;
  mono: boolean;
  muted: boolean;
}

export class PdfReportComposer {
  private doc!: PDFDocument;
  private page!: PDFPage;
  private y = TOP_BODY_Y;
  private fontRegular!: PDFFont;
  private fontBold!: PDFFont;
  private fontMono!: PDFFont;
  private fontMonoBold!: PDFFont;

  private constructor() {}

  static async create(meta: {
    title: string;
    subject: string;
    createdAt?: string;
  }): Promise<PdfReportComposer> {
    const composer = new PdfReportComposer();
    composer.doc = await PDFDocument.create();
    composer.doc.setTitle(sanitizePdfText(meta.title));
    composer.doc.setAuthor("Origin AI");
    composer.doc.setSubject(sanitizePdfText(meta.subject));
    composer.doc.setCreator("Origin AI Verification Engine");
    composer.doc.setProducer("pdf-lib (Origin AI PDF Exporter)");
    if (meta.createdAt) {
      const parsed = new Date(meta.createdAt);
      if (!Number.isNaN(parsed.getTime())) {
        composer.doc.setCreationDate(parsed);
      }
    }

    composer.fontRegular = await composer.doc.embedFont(StandardFonts.Helvetica);
    composer.fontBold = await composer.doc.embedFont(StandardFonts.HelveticaBold);
    composer.fontMono = await composer.doc.embedFont(StandardFonts.Courier);
    composer.fontMonoBold = await composer.doc.embedFont(StandardFonts.CourierBold);

    composer.addNewPage();
    return composer;
  }

  private addNewPage(): void {
    this.page = this.doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    this.y = TOP_BODY_Y;
  }

  private ensureSpace(neededHeight: number): boolean {
    if (this.y - neededHeight < FOOTER_SAFE_Y) {
      this.addNewPage();
      return true;
    }
    return false;
  }

  private getFont(bold?: boolean, mono?: boolean): PDFFont {
    if (mono) return bold ? this.fontMonoBold : this.fontMono;
    return bold ? this.fontBold : this.fontRegular;
  }

  private wrapString(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
    const clean = sanitizePdfText(text);
    if (!clean) return [""];
    const result: string[] = [];
    const paragraphs = clean.split("\n");

    for (const para of paragraphs) {
      const trimmed = para.trimEnd();
      if (!trimmed) {
        result.push("");
        continue;
      }

      const words = trimmed.split(/(\s+)/).filter((part) => part.length > 0);
      let current = "";

      for (const word of words) {
        const isSpace = /^\s+$/.test(word);
        if (isSpace) {
          if (current.length > 0 && font.widthOfTextAtSize(current + " ", fontSize) <= maxWidth) {
            current += " ";
          }
          continue;
        }

        const candidate = current ? `${current}${word}` : word;
        if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
          current = candidate;
          continue;
        }

        if (current) {
          result.push(current.trimEnd());
          current = "";
        }

        if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
          current = word;
        } else {
          // Break long unbroken tokens (URLs, file paths, hashes) at character boundaries
          let chunk = "";
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, fontSize) <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) result.push(chunk);
              chunk = ch;
            }
          }
          current = chunk;
        }
      }

      if (current.trimEnd()) {
        result.push(current.trimEnd());
      }
    }

    return result.length > 0 ? result : [""];
  }

  addCoverHeader(params: {
    brandName: string;
    reportTitle: string;
    subtitle: string;
    scanId: string;
    verdictLabel: string;
    confidence: string;
    aiLikelihood: number;
    scoreSemanticsNote: string;
    metadataItems: Array<{ label: string; value: string }>;
  }): void {
    const boxTop = PAGE_HEIGHT - 36;
    const headerHeight = 86;

    this.page.drawRectangle({
      x: PAGE_MARGIN,
      y: boxTop - headerHeight,
      width: CONTENT_WIDTH,
      height: headerHeight,
      color: COLORS.headerBg,
    });

    // Restrained lime top stripe
    this.page.drawRectangle({
      x: PAGE_MARGIN,
      y: boxTop - 3,
      width: CONTENT_WIDTH,
      height: 3,
      color: COLORS.limeAccent,
    });

    this.page.drawText(sanitizePdfText(params.brandName.toUpperCase()), {
      x: PAGE_MARGIN + 16,
      y: boxTop - 22,
      size: 9,
      font: this.fontMonoBold,
      color: COLORS.limeAccent,
    });

    this.page.drawText(sanitizePdfText(`ID: ${params.scanId}`), {
      x: PAGE_MARGIN + 140,
      y: boxTop - 22,
      size: 8.5,
      font: this.fontMono,
      color: rgb(0.75, 0.77, 0.8),
    });

    this.page.drawText(sanitizePdfText(params.reportTitle), {
      x: PAGE_MARGIN + 16,
      y: boxTop - 46,
      size: 18,
      font: this.fontBold,
      color: COLORS.headerText,
    });

    const subLines = this.wrapString(params.subtitle, this.fontRegular, 9.5, CONTENT_WIDTH - 32);
    this.page.drawText(subLines[0] ?? "", {
      x: PAGE_MARGIN + 16,
      y: boxTop - 65,
      size: 9.5,
      font: this.fontRegular,
      color: rgb(0.78, 0.8, 0.83),
    });

    this.y = boxTop - headerHeight - 14;

    // Scorecard strip
    const cardHeight = 56;
    this.page.drawRectangle({
      x: PAGE_MARGIN,
      y: this.y - cardHeight,
      width: CONTENT_WIDTH,
      height: cardHeight,
      color: COLORS.surface,
      borderColor: COLORS.border,
      borderWidth: 0.75,
    });

    this.page.drawText("FINAL ASSESSMENT VERDICT", {
      x: PAGE_MARGIN + 14,
      y: this.y - 16,
      size: 7.5,
      font: this.fontMonoBold,
      color: COLORS.muted,
    });
    this.page.drawText(sanitizePdfText(params.verdictLabel), {
      x: PAGE_MARGIN + 14,
      y: this.y - 34,
      size: 14,
      font: this.fontBold,
      color: COLORS.ink,
    });
    this.page.drawText(
      sanitizePdfText(
        `Confidence: ${params.confidence.toUpperCase()}  |  ${params.scoreSemanticsNote}`,
      ),
      {
        x: PAGE_MARGIN + 14,
        y: this.y - 48,
        size: 7.5,
        font: this.fontRegular,
        color: COLORS.muted,
      },
    );

    const scoreBoxX = PAGE_MARGIN + CONTENT_WIDTH - 134;
    this.page.drawLine({
      start: { x: scoreBoxX, y: this.y - 8 },
      end: { x: scoreBoxX, y: this.y - cardHeight + 8 },
      thickness: 0.75,
      color: COLORS.border,
    });
    this.page.drawText("AI-LIKELIHOOD INDEX", {
      x: scoreBoxX + 14,
      y: this.y - 16,
      size: 7.5,
      font: this.fontMonoBold,
      color: COLORS.muted,
    });
    this.page.drawText(`${params.aiLikelihood}/100`, {
      x: scoreBoxX + 14,
      y: this.y - 37,
      size: 16,
      font: this.fontMonoBold,
      color: COLORS.ink,
    });

    this.y -= cardHeight + 12;

    // Compact metadata grid (2 columns)
    const rows = Math.ceil(params.metadataItems.length / 2);
    const metaHeight = rows * 16 + 14;
    this.page.drawRectangle({
      x: PAGE_MARGIN,
      y: this.y - metaHeight,
      width: CONTENT_WIDTH,
      height: metaHeight,
      borderColor: COLORS.border,
      borderWidth: 0.6,
    });

    const halfW = CONTENT_WIDTH / 2;
    for (let i = 0; i < params.metadataItems.length; i += 1) {
      const item = params.metadataItems[i]!;
      const col = i % 2;
      const row = Math.floor(i / 2);
      const cellX = PAGE_MARGIN + 10 + col * halfW;
      const cellY = this.y - 15 - row * 16;

      this.page.drawText(sanitizePdfText(`${item.label}:`), {
        x: cellX,
        y: cellY,
        size: 8,
        font: this.fontBold,
        color: COLORS.muted,
      });

      const labelWidth = this.fontBold.widthOfTextAtSize(sanitizePdfText(`${item.label}: `), 8);
      const avail = halfW - labelWidth - 18;
      const valLines = this.wrapString(item.value, this.fontRegular, 8, Math.max(40, avail));
      this.page.drawText(valLines[0] ?? "", {
        x: cellX + labelWidth + 2,
        y: cellY,
        size: 8,
        font: this.fontRegular,
        color: COLORS.ink,
      });
    }

    this.y -= metaHeight + 14;
  }

  addSectionHeading(title: string, subtitle?: string): void {
    const subLines = subtitle
      ? this.wrapString(subtitle, this.fontRegular, 8.5, CONTENT_WIDTH)
      : [];
    // Keep heading together with at least 48pt of following body content
    const minBlock = 26 + subLines.length * 11 + 48;
    this.ensureSpace(minBlock);

    this.y -= 4;
    this.page.drawRectangle({
      x: PAGE_MARGIN,
      y: this.y - 14,
      width: 3,
      height: 14,
      color: COLORS.limeAccent,
    });

    this.page.drawText(sanitizePdfText(title), {
      x: PAGE_MARGIN + 9,
      y: this.y - 11,
      size: 11.5,
      font: this.fontBold,
      color: COLORS.ink,
    });

    this.y -= 17;
    this.page.drawLine({
      start: { x: PAGE_MARGIN, y: this.y },
      end: { x: PAGE_MARGIN + CONTENT_WIDTH, y: this.y },
      thickness: 0.6,
      color: COLORS.border,
    });
    this.y -= 8;

    for (const line of subLines) {
      this.page.drawText(line, {
        x: PAGE_MARGIN,
        y: this.y - 8,
        size: 8.5,
        font: this.fontRegular,
        color: COLORS.muted,
      });
      this.y -= 11.5;
    }
    if (subLines.length > 0) this.y -= 3;
  }

  addSubHeading(title: string): void {
    this.ensureSpace(36);
    this.y -= 4;
    this.page.drawText(sanitizePdfText(title), {
      x: PAGE_MARGIN,
      y: this.y - 9,
      size: 9.5,
      font: this.fontBold,
      color: COLORS.ink,
    });
    this.y -= 15;
  }

  addParagraph(text: string, options?: { size?: number; muted?: boolean; indent?: number }): void {
    const size = options?.size ?? 8.75;
    const lineHeight = size + 3.5;
    const indent = options?.indent ?? 0;
    const lines = this.wrapString(text, this.fontRegular, size, CONTENT_WIDTH - indent);

    for (const line of lines) {
      this.ensureSpace(lineHeight + 2);
      if (line) {
        this.page.drawText(line, {
          x: PAGE_MARGIN + indent,
          y: this.y - size,
          size,
          font: this.fontRegular,
          color: options?.muted ? COLORS.muted : COLORS.ink,
        });
      }
      this.y -= lineHeight;
    }
    this.y -= 4;
  }

  addCalloutBox(title: string, body: string): void {
    const titleStr = sanitizePdfText(title);
    const bodyLines = this.wrapString(body, this.fontRegular, 8.25, CONTENT_WIDTH - 20);
    const lineHeight = 11.2;
    const boxHeight = 20 + bodyLines.length * lineHeight + 6;
    this.ensureSpace(boxHeight + 6);

    this.page.drawRectangle({
      x: PAGE_MARGIN,
      y: this.y - boxHeight,
      width: CONTENT_WIDTH,
      height: boxHeight,
      color: COLORS.surface,
      borderColor: COLORS.border,
      borderWidth: 0.75,
    });

    this.page.drawText(titleStr, {
      x: PAGE_MARGIN + 10,
      y: this.y - 14,
      size: 8.5,
      font: this.fontBold,
      color: COLORS.ink,
    });

    let lineY = this.y - 26;
    for (const line of bodyLines) {
      if (line) {
        this.page.drawText(line, {
          x: PAGE_MARGIN + 10,
          y: lineY,
          size: 8.25,
          font: this.fontRegular,
          color: COLORS.muted,
        });
      }
      lineY -= lineHeight;
    }

    this.y -= boxHeight + 8;
  }

  addKeyValueRows(items: Array<{ label: string; value: string; monoValue?: boolean }>): void {
    const labelColW = 158;
    const valColW = CONTENT_WIDTH - labelColW - 12;
    const fontSize = 8.4;
    const lineHeight = 11.5;

    for (const item of items) {
      const valFont = item.monoValue ? this.fontMono : this.fontRegular;
      const valLines = this.wrapString(item.value, valFont, fontSize, valColW);
      const rowH = Math.max(14, valLines.length * lineHeight + 3);
      this.ensureSpace(rowH + 2);

      this.page.drawText(sanitizePdfText(item.label), {
        x: PAGE_MARGIN,
        y: this.y - fontSize,
        size: fontSize,
        font: this.fontBold,
        color: COLORS.muted,
      });

      let lineY = this.y - fontSize;
      for (const line of valLines) {
        if (line) {
          this.page.drawText(line, {
            x: PAGE_MARGIN + labelColW + 8,
            y: lineY,
            size: fontSize,
            font: valFont,
            color: COLORS.ink,
          });
        }
        lineY -= lineHeight;
      }

      this.y -= rowH;
    }
    this.y -= 5;
  }

  addBulletList(items: string[]): void {
    const size = 8.4;
    const lineHeight = 11.4;
    for (const item of items) {
      const lines = this.wrapString(item, this.fontRegular, size, CONTENT_WIDTH - 14);
      const needed = lines.length * lineHeight + 2;
      this.ensureSpace(needed);

      this.page.drawText("-", {
        x: PAGE_MARGIN + 3,
        y: this.y - size,
        size,
        font: this.fontBold,
        color: COLORS.muted,
      });

      for (const line of lines) {
        if (line) {
          this.page.drawText(line, {
            x: PAGE_MARGIN + 13,
            y: this.y - size,
            size,
            font: this.fontRegular,
            color: COLORS.ink,
          });
        }
        this.y -= lineHeight;
      }
      this.y -= 1.5;
    }
    this.y -= 4;
  }

  private wrapCellInput(
    cell: TableCellInput,
    col: PdfTableColumn,
    fontSize: number,
  ): WrappedCellLine[] {
    const maxWidth = Math.max(20, col.width - 10);
    if (typeof cell === "string") {
      const font = this.getFont(col.bold, col.mono);
      return this.wrapString(cell, font, fontSize, maxWidth).map((text) => ({
        text,
        bold: Boolean(col.bold),
        mono: Boolean(col.mono),
        muted: false,
      }));
    }

    const lines: WrappedCellLine[] = [];
    for (const seg of cell) {
      const isBold = seg.bold ?? col.bold ?? false;
      const isMono = seg.mono ?? col.mono ?? false;
      const font = this.getFont(isBold, isMono);
      const wrapped = this.wrapString(seg.text, font, fontSize, maxWidth);
      for (const line of wrapped) {
        lines.push({
          text: line,
          bold: isBold,
          mono: isMono,
          muted: Boolean(seg.muted),
        });
      }
    }
    return lines.length > 0 ? lines : [{ text: "", bold: false, mono: false, muted: false }];
  }

  private drawTableHeader(columns: PdfTableColumn[]): void {
    const headerHeight = 20;
    this.page.drawRectangle({
      x: PAGE_MARGIN,
      y: this.y - headerHeight,
      width: CONTENT_WIDTH,
      height: headerHeight,
      color: COLORS.tableHeaderBg,
      borderColor: COLORS.border,
      borderWidth: 0.6,
    });

    let x = PAGE_MARGIN;
    for (const col of columns) {
      this.page.drawText(sanitizePdfText(col.header.toUpperCase()), {
        x: x + 5,
        y: this.y - 13,
        size: 7.2,
        font: this.fontMonoBold,
        color: COLORS.muted,
      });
      x += col.width;
    }
    this.y -= headerHeight;
  }

  private drawStatusBadge(
    statusText: string,
    cellX: number,
    cellTopY: number,
    colWidth: number,
  ): void {
    const normalized = sanitizePdfText(statusText).toUpperCase().trim();
    const isFail = normalized === "FAIL" || normalized === "FAILED";
    const isWarn =
      normalized.includes("NOT_MEASURED") ||
      normalized.includes("NOT MEASURED") ||
      normalized.includes("INCONCLUSIVE") ||
      normalized.includes("PARTIAL");

    const bg = isFail ? COLORS.failBg : isWarn ? COLORS.warnBg : COLORS.passBg;
    const fg = isFail ? COLORS.failText : isWarn ? COLORS.warnText : COLORS.passText;
    const label = normalized.replace(/_/g, " ");
    const textWidth = this.fontMonoBold.widthOfTextAtSize(label, 7);
    const pillW = Math.min(colWidth - 8, textWidth + 10);
    const pillH = 13;

    this.page.drawRectangle({
      x: cellX + 4,
      y: cellTopY - 16,
      width: pillW,
      height: pillH,
      color: bg,
      borderColor: fg,
      borderWidth: 0.35,
    });

    this.page.drawText(label, {
      x: cellX + 4 + (pillW - textWidth) / 2,
      y: cellTopY - 12,
      size: 7,
      font: this.fontMonoBold,
      color: fg,
    });
  }

  addTable(
    columns: PdfTableColumn[],
    rows: TableCellInput[][],
    options?: { fontSize?: number; repeatHeader?: boolean },
  ): void {
    if (rows.length === 0) return;
    const fontSize = options?.fontSize ?? 7.8;
    const lineHeight = fontSize + 2.6;
    const repeatHeader = options?.repeatHeader ?? true;

    // Ensure at least header + 1 compact row fit before starting the table
    this.ensureSpace(44);
    this.drawTableHeader(columns);

    for (let r = 0; r < rows.length; r += 1) {
      const row = rows[r]!;
      const wrappedCols = columns.map((col, idx) =>
        this.wrapCellInput(row[idx] ?? "", col, fontSize),
      );
      const maxLines = Math.max(1, ...wrappedCols.map((lines) => lines.length));
      const rowHeight = Math.max(19, maxLines * lineHeight + 10);

      // Avoid splitting normal rows across pages; repeat table header cleanly
      if (this.y - rowHeight < FOOTER_SAFE_Y && this.y < TOP_BODY_Y - 30) {
        this.addNewPage();
        if (repeatHeader) {
          this.drawTableHeader(columns);
        }
      }

      const rowTop = this.y;
      const bg = r % 2 === 1 ? COLORS.zebraBg : rgb(1, 1, 1);

      this.page.drawRectangle({
        x: PAGE_MARGIN,
        y: rowTop - rowHeight,
        width: CONTENT_WIDTH,
        height: rowHeight,
        color: bg,
        borderColor: COLORS.border,
        borderWidth: 0.45,
      });

      let x = PAGE_MARGIN;
      for (let c = 0; c < columns.length; c += 1) {
        const col = columns[c]!;
        if (col.isStatus && typeof row[c] === "string") {
          this.drawStatusBadge(row[c] as string, x, rowTop, col.width);
        } else {
          const lines = wrappedCols[c]!;
          let lineY = rowTop - 5 - fontSize;
          for (const line of lines) {
            if (line.text) {
              this.page.drawText(line.text, {
                x: x + 5,
                y: lineY,
                size: fontSize,
                font: this.getFont(line.bold, line.mono),
                color: line.muted ? COLORS.muted : COLORS.ink,
              });
            }
            lineY -= lineHeight;
          }
        }
        x += col.width;
      }

      this.y = rowTop - rowHeight;
    }

    this.y -= 10;
  }

  async finalizeBytes(params: {
    brandName: string;
    scanId: string;
    shortLabel: string;
  }): Promise<Uint8Array> {
    const pages = this.doc.getPages();
    const totalPages = pages.length;

    for (let i = 0; i < totalPages; i += 1) {
      const p = pages[i]!;

      // Subtle top running header on pages 2..N
      if (i > 0) {
        p.drawText(sanitizePdfText(`${params.brandName.toUpperCase()}  |  ${params.shortLabel}`), {
          x: PAGE_MARGIN,
          y: PAGE_HEIGHT - 28,
          size: 7.5,
          font: this.fontMono,
          color: COLORS.lightMuted,
        });
        const cleanReportLabel = sanitizePdfText(`Report ID: ${params.scanId}`);
        p.drawText(cleanReportLabel, {
          x: PAGE_MARGIN + CONTENT_WIDTH - this.fontMono.widthOfTextAtSize(cleanReportLabel, 7.5),
          y: PAGE_HEIGHT - 28,
          size: 7.5,
          font: this.fontMono,
          color: COLORS.lightMuted,
        });
        p.drawLine({
          start: { x: PAGE_MARGIN, y: PAGE_HEIGHT - 34 },
          end: { x: PAGE_MARGIN + CONTENT_WIDTH, y: PAGE_HEIGHT - 34 },
          thickness: 0.45,
          color: COLORS.border,
        });
      }

      // Consistent footer on every page
      p.drawLine({
        start: { x: PAGE_MARGIN, y: 38 },
        end: { x: PAGE_MARGIN + CONTENT_WIDTH, y: 38 },
        thickness: 0.5,
        color: COLORS.border,
      });

      const leftText = sanitizePdfText(
        `${params.brandName} · Forensic & Security Verification Report`,
      );
      const centerText = sanitizePdfText(`ID: ${params.scanId.slice(0, 12)}`);
      const rightText = `Page ${i + 1} of ${totalPages}`;

      p.drawText(leftText, {
        x: PAGE_MARGIN,
        y: 25,
        size: 7.5,
        font: this.fontRegular,
        color: COLORS.lightMuted,
      });

      const centerWidth = this.fontMono.widthOfTextAtSize(centerText, 7.5);
      p.drawText(centerText, {
        x: PAGE_MARGIN + (CONTENT_WIDTH - centerWidth) / 2,
        y: 25,
        size: 7.5,
        font: this.fontMono,
        color: COLORS.lightMuted,
      });

      const rightWidth = this.fontMono.widthOfTextAtSize(rightText, 7.5);
      p.drawText(rightText, {
        x: PAGE_MARGIN + CONTENT_WIDTH - rightWidth,
        y: 25,
        size: 7.5,
        font: this.fontMono,
        color: COLORS.muted,
      });
    }

    return this.doc.save();
  }
}
