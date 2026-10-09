import { describe, expect, it } from "vitest";
import {
  FileValidationError,
  normalizeFilename,
  validateFilePrefix,
  validateFileTail,
  validateTrustedVideoMetadata,
  validateUploadMetadata,
} from "@/lib/file-validation";

const png = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2,
  0, 0, 0, 3,
]);

describe("file validation", () => {
  it("normalizes filenames to bounded safe names", () => {
    expect(normalizeFilename("../résumé<script>.pdf")).toBe(".._r_sum__script_.pdf");
    expect(normalizeFilename("\u0000\u0001")).toBe("untitled-file");
  });

  it("enforces kind, MIME, and size limits", () => {
    expect(() =>
      validateUploadMetadata({
        kind: "image",
        filename: "x.png",
        contentType: "text/plain",
        size: 10,
      }),
    ).toThrow(FileValidationError);
    expect(() =>
      validateUploadMetadata({
        kind: "video",
        filename: "x.mp4",
        contentType: "video/mp4",
        size: 201 * 1024 * 1024,
      }),
    ).toThrow(FileValidationError);
    expect(
      validateUploadMetadata({
        kind: "image",
        filename: "x.png",
        contentType: "image/png",
        size: 10,
      }),
    ).toEqual({ filename: "x.png", contentType: "image/png", size: 10 });
  });

  it("rejects MIME spoofing and accepts matching signatures", () => {
    expect(() =>
      validateFilePrefix({
        bytes: new TextEncoder().encode("not a png"),
        contentType: "image/png",
      }),
    ).toThrow("does not match");
    expect(validateFilePrefix({ bytes: png, contentType: "image/png" })).toEqual({
      verifiedMimeType: "image/png",
      width: 2,
      height: 3,
    });
  });

  it("enforces trusted video metadata limits", () => {
    expect(() => validateTrustedVideoMetadata({ durationSeconds: 2 * 60 * 60 + 1 })).toThrow(
      FileValidationError,
    );
    expect(() => validateTrustedVideoMetadata({ width: 9_000 })).toThrow(FileValidationError);
  });

  it("rejects truncated tail markers where the format supports them", () => {
    expect(() =>
      validateFileTail({
        bytes: new Uint8Array([0xff, 0xd8]),
        contentType: "image/jpeg",
        totalSize: 2,
      }),
    ).toThrow(FileValidationError);
    expect(() =>
      validateFileTail({
        bytes: new TextEncoder().encode("%PDF-1.7"),
        contentType: "application/pdf",
        totalSize: 8,
      }),
    ).toThrow(FileValidationError);
  });
});
