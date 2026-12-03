import { FILE_RULES, MAX_VALIDATION_PREFIX_BYTES, type AssetKind } from "./assets";

export class FileValidationError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "FileValidationError";
  }
}

export function normalizeFilename(filename: string): string {
  const normalized = filename
    .normalize("NFKC")
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/[\\/]/g, "_")
    .trim();
  const safe = normalized
    .replace(/[^A-Za-z0-9._ -]/g, "_")
    .replace(/\s+/g, " ")
    .slice(0, 160);
  return /[A-Za-z0-9]/.test(safe) ? safe : "untitled-file";
}

export function validateUploadMetadata(input: {
  kind: AssetKind;
  filename: string;
  contentType: string;
  size: number;
}): { filename: string; contentType: string; size: number } {
  const rule = FILE_RULES[input.kind];
  if (!rule) throw new FileValidationError("unsupported_kind", "Unsupported file type.");
  if (!Number.isSafeInteger(input.size) || input.size <= 0)
    throw new FileValidationError("invalid_size", "Invalid file size.");
  if (input.size > rule.maxBytes)
    throw new FileValidationError("file_too_large", "File exceeds the permitted size.");
  if (!rule.mimeTypes.includes(input.contentType))
    throw new FileValidationError("unsupported_type", "Unsupported file type.");
  return {
    filename: normalizeFilename(input.filename),
    contentType: input.contentType,
    size: input.size,
  };
}

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  return signature.every((value, index) => bytes[offset + index] === value);
}

function byteAt(bytes: Uint8Array, offset: number): number {
  return bytes[offset] ?? 0;
}

function containsSignature(bytes: Uint8Array, signature: number[]): boolean {
  for (let offset = 0; offset <= bytes.length - signature.length; offset += 1) {
    if (startsWith(bytes, signature, offset)) return true;
  }
  return false;
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.slice(offset, offset + length));
}

function readUint24LE(bytes: Uint8Array, offset: number): number {
  return (
    byteAt(bytes, offset) | (byteAt(bytes, offset + 1) << 8) | (byteAt(bytes, offset + 2) << 16)
  );
}

function imageDimensions(
  bytes: Uint8Array,
  contentType: string,
): { width: number; height: number } | null {
  if (
    contentType === "image/png" &&
    startsWith(bytes, [0x89, 0x50, 0x4e, 0x47]) &&
    bytes.length >= 24
  ) {
    return {
      width: new DataView(bytes.buffer, bytes.byteOffset).getUint32(16),
      height: new DataView(bytes.buffer, bytes.byteOffset).getUint32(20),
    };
  }
  if (
    contentType === "image/webp" &&
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    readAscii(bytes, 8, 4) === "WEBP"
  ) {
    if (readAscii(bytes, 12, 4) === "VP8X" && bytes.length >= 30) {
      return { width: readUint24LE(bytes, 24) + 1, height: readUint24LE(bytes, 27) + 1 };
    }
    if (
      readAscii(bytes, 12, 4) === "VP8 " &&
      bytes.length >= 32 &&
      startsWith(bytes, [0x9d, 0x01, 0x2a], 23)
    ) {
      return {
        width: byteAt(bytes, 26) | (byteAt(bytes, 27) << 8),
        height: byteAt(bytes, 28) | (byteAt(bytes, 29) << 8),
      };
    }
    if (readAscii(bytes, 12, 4) === "VP8L" && bytes.length >= 25 && bytes[20] === 0x2f) {
      return {
        width: 1 + ((byteAt(bytes, 21) | (byteAt(bytes, 22) << 8)) & 0x3fff),
        height:
          1 +
          (((byteAt(bytes, 22) >> 6) | (byteAt(bytes, 23) << 2) | (byteAt(bytes, 24) << 10)) &
            0x3fff),
      };
    }
    return null;
  }
  if (contentType !== "image/jpeg" || !startsWith(bytes, [0xff, 0xd8, 0xff])) return null;
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = byteAt(bytes, offset + 1);
    offset += 2;
    if (marker === 0xd8 || marker === 0xd9) continue;
    if (offset + 2 > bytes.length) return null;
    const length = (byteAt(bytes, offset) << 8) | byteAt(bytes, offset + 1);
    if (length < 2 || offset + length > bytes.length) return null;
    const isStartOfFrame = marker >= 0xc0 && marker <= 0xc3;
    if (
      isStartOfFrame ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (length < 7) return null;
      return {
        height: (byteAt(bytes, offset + 3) << 8) | byteAt(bytes, offset + 4),
        width: (byteAt(bytes, offset + 5) << 8) | byteAt(bytes, offset + 6),
      };
    }
    offset += length;
  }
  return null;
}

function verifySignature(bytes: Uint8Array, contentType: string): boolean {
  if (contentType === "image/jpeg") return startsWith(bytes, [0xff, 0xd8, 0xff]);
  if (contentType === "image/png")
    return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (contentType === "image/webp")
    return startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && readAscii(bytes, 8, 4) === "WEBP";
  if (contentType === "application/pdf") return readAscii(bytes, 0, 5) === "%PDF-";
  if (contentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]);
  if (contentType === "video/webm") return startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3]);
  if (contentType === "video/mp4" || contentType === "video/quicktime")
    return readAscii(bytes, 4, 4) === "ftyp";
  if (contentType === "text/plain") {
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return !text.includes("\u0000");
    } catch {
      return false;
    }
  }
  return false;
}

function detectMimeType(bytes: Uint8Array, claimedType: string): string | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && readAscii(bytes, 8, 4) === "WEBP")
    return "image/webp";
  if (readAscii(bytes, 0, 5) === "%PDF-") return "application/pdf";
  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return "video/webm";
  if (readAscii(bytes, 4, 4) === "ftyp")
    return readAscii(bytes, 8, 4) === "qt  " ? "video/quicktime" : "video/mp4";
  if (
    claimedType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" &&
    startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])
  )
    return claimedType;
  if (claimedType === "text/plain" && verifySignature(bytes, claimedType)) return claimedType;
  return null;
}

export const MIME_EXTENSION_MAP: Record<string, string[]> = {
  "image/jpeg": [".jpg", ".jpeg", ".jpe", ".jif", ".jfif"],
  "image/png": [".png"],
  "image/webp": [".webp"],
  "application/pdf": [".pdf"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
  "video/webm": [".webm"],
  "video/mp4": [".mp4"],
  "video/quicktime": [".mov"],
  "text/plain": [".txt"],
};

export function validateFileExtension(filename: string, verifiedMimeType: string): void {
  const dotIndex = filename.lastIndexOf(".");
  if (dotIndex === -1) {
    return;
  }
  const ext = filename.slice(dotIndex).toLowerCase();
  const allowed = MIME_EXTENSION_MAP[verifiedMimeType];
  if (allowed && !allowed.includes(ext)) {
    throw new FileValidationError(
      "extension_mismatch",
      `File extension "${ext}" does not match its inspected content type (${verifiedMimeType}).`,
    );
  }
}

export function validateFilePrefix(input: {
  bytes: Uint8Array;
  contentType: string;
  filename?: string;
  enforceMinDimensions?: boolean;
}): {
  verifiedMimeType: string;
  width?: number;
  height?: number;
} {
  if (input.bytes.length === 0) {
    throw new FileValidationError("invalid_prefix", "File could not be inspected safely.");
  }
  const bytes =
    input.bytes.length > MAX_VALIDATION_PREFIX_BYTES
      ? input.bytes.slice(0, MAX_VALIDATION_PREFIX_BYTES)
      : input.bytes;
  if (!verifySignature(bytes, input.contentType)) {
    throw new FileValidationError(
      "signature_mismatch",
      "File content does not match its declared type.",
    );
  }
  const verifiedMimeType = detectMimeType(bytes, input.contentType);
  if (verifiedMimeType !== input.contentType)
    throw new FileValidationError(
      "mime_mismatch",
      "File content does not match its declared type.",
    );

  if (input.filename) {
    validateFileExtension(input.filename, verifiedMimeType);
  }

  const dimensions =
    imageDimensions(bytes, input.contentType) ?? imageDimensions(input.bytes, input.contentType);
  if (input.contentType.startsWith("image/") && !dimensions)
    throw new FileValidationError(
      "truncated_or_unsupported_image",
      "Image could not be safely inspected.",
    );
  if (dimensions) {
    if (dimensions.width <= 0 || dimensions.height <= 0) {
      throw new FileValidationError(
        "image_dimensions_invalid",
        "Image dimensions must be greater than zero.",
      );
    }
    if (input.enforceMinDimensions && (dimensions.width < 16 || dimensions.height < 16)) {
      throw new FileValidationError(
        "min_dimensions_failed",
        "Image dimensions are too small (minimum 16×16 pixels).",
      );
    }
    if (
      dimensions.width > 10_000 ||
      dimensions.height > 10_000 ||
      dimensions.width * dimensions.height > 40_000_000
    ) {
      throw new FileValidationError(
        "image_dimensions_exceeded",
        "Image dimensions exceed the permitted limits (maximum 10,000×10,000 or 40 Megapixels).",
      );
    }
  }
  return { verifiedMimeType, ...(dimensions ?? {}) };
}

export function validateFileTail(input: {
  bytes: Uint8Array;
  contentType: string;
  totalSize: number;
}): void {
  if (input.contentType === "image/jpeg" && !startsWith(input.bytes.slice(-2), [0xff, 0xd9])) {
    throw new FileValidationError("truncated_jpeg", "JPEG file is incomplete.");
  }
  if (
    input.contentType === "image/png" &&
    !containsSignature(input.bytes, [0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82])
  ) {
    throw new FileValidationError("truncated_png", "PNG file is incomplete.");
  }
  if (input.contentType === "image/webp") {
    const view = new DataView(input.bytes.buffer, input.bytes.byteOffset);
    if (input.bytes.length < 8 || view.getUint32(4, true) + 8 !== input.totalSize)
      throw new FileValidationError("truncated_webp", "WebP file is incomplete.");
  }
  if (
    input.contentType === "application/pdf" &&
    !new TextDecoder().decode(input.bytes).includes("%%EOF")
  ) {
    throw new FileValidationError("truncated_pdf", "PDF file is incomplete.");
  }
  if (
    input.contentType ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" &&
    !containsSignature(input.bytes, [0x50, 0x4b, 0x05, 0x06]) &&
    !containsSignature(input.bytes, [0x50, 0x4b, 0x06, 0x06])
  ) {
    throw new FileValidationError("truncated_docx", "Document archive is incomplete.");
  }
}

export function validateTrustedVideoMetadata(input: {
  durationSeconds?: number;
  width?: number;
  height?: number;
}): void {
  if (
    input.durationSeconds !== undefined &&
    (!Number.isFinite(input.durationSeconds) ||
      input.durationSeconds <= 0 ||
      input.durationSeconds > 2 * 60 * 60)
  ) {
    throw new FileValidationError(
      "video_duration_exceeded",
      "Video duration exceeds the permitted limits.",
    );
  }
  if (input.width !== undefined && (input.width <= 0 || input.width > 8_192))
    throw new FileValidationError(
      "video_width_exceeded",
      "Video dimensions exceed the permitted limits.",
    );
  if (input.height !== undefined && (input.height <= 0 || input.height > 8_192))
    throw new FileValidationError(
      "video_height_exceeded",
      "Video dimensions exceed the permitted limits.",
    );
}
