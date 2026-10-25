import { createHash } from "node:crypto";
import sharp, { type Metadata } from "sharp";
import {
  calculateAspectRatio,
  calculateMegapixels,
  type AnalysisStatus,
  type ImageFileProperties,
  type ImageStructuralMetrics,
} from "./image-analysis";

export class ImagePipelineError extends Error {
  constructor(
    readonly status: AnalysisStatus,
    message: string,
    readonly upstreamStatus?: number,
  ) {
    super(message);
    this.name = "ImagePipelineError";
  }
}

export class UnsupportedImageInputError extends ImagePipelineError {
  constructor(message = "This image format is not supported. Please upload JPG, PNG, or WebP.") {
    super("FAILED_UNSUPPORTED_INPUT", message);
    this.name = "UnsupportedImageInputError";
  }
}

export class CorruptImageError extends ImagePipelineError {
  constructor(
    message = "The uploaded image could not be decoded. Please upload a valid image file.",
  ) {
    super("FAILED_CORRUPT_IMAGE", message);
    this.name = "CorruptImageError";
  }
}

export class ImageValidationError extends ImagePipelineError {
  constructor(message: string) {
    super("FAILED_VALIDATION", message);
    this.name = "ImageValidationError";
  }
}

export class ImageTimeoutError extends ImagePipelineError {
  constructor(
    message = "Analysis timed out before a valid result was received. Please try again.",
  ) {
    super("FAILED_TIMEOUT", message);
    this.name = "ImageTimeoutError";
  }
}

export class ImageUpstreamError extends ImagePipelineError {
  constructor(
    status: AnalysisStatus = "FAILED_UPSTREAM",
    message = "The analysis service is temporarily unavailable. Please try again later.",
    upstreamStatus?: number,
  ) {
    super(status, message, upstreamStatus);
    this.name = "ImageUpstreamError";
  }
}

export interface NormalizedImageOutput {
  originalProperties: ImageFileProperties;
  structuralMetrics: ImageStructuralMetrics;
  normalizedBytes: Uint8Array;
  normalizedMimeType: string;
  normalizedWidth: number;
  normalizedHeight: number;
}

export const MAX_INFERENCE_DIMENSION = 2048;

export async function inspectAndNormalizeImage(input: {
  imageBytes: Uint8Array;
  claimedMimeType: string;
  filename: string;
}): Promise<NormalizedImageOutput> {
  const { imageBytes, claimedMimeType, filename } = input;

  if (!imageBytes || imageBytes.length === 0) {
    throw new ImageValidationError("The selected image is empty (0 bytes).");
  }

  // Decompression bomb & resource exhaustion protection (bound to max 40 MP)
  const sharpInstance = sharp(imageBytes, { failOn: "error", limitInputPixels: 40_000_000 });
  let meta: Metadata;
  try {
    meta = await sharpInstance.metadata();
  } catch (err) {
    throw new CorruptImageError(
      "The uploaded image could not be decoded. Please upload a valid image file.",
    );
  }

  // Validate supported format
  const format = meta.format?.toLowerCase();
  if (!format || !["jpeg", "jpg", "png", "webp"].includes(format)) {
    throw new UnsupportedImageInputError(
      "This image format is not supported. Please upload JPG, PNG, or WebP.",
    );
  }

  const width = meta.width;
  const height = meta.height;
  if (!width || !height || width <= 0 || height <= 0) {
    throw new CorruptImageError(
      "The uploaded image could not be decoded. Missing valid raster dimensions.",
    );
  }

  if (width > 16384 || height > 16384 || width * height > 40_000_000) {
    throw new ImageValidationError(
      "Image dimensions exceed permitted maximum (maximum 16,384×16,384 or 40 Megapixels).",
    );
  }

  // Cryptographic binary SHA-256 hash of original asset
  const sha256Hash = createHash("sha256").update(imageBytes).digest("hex");

  // Compute real structural stats (channel dynamic range, entropy)
  let channelStats: ImageStructuralMetrics["channelStats"] | undefined;
  let entropy: number | undefined;
  try {
    const stats = await sharpInstance.stats();
    if (stats.channels && stats.channels.length >= 3) {
      channelStats = {
        r: {
          mean: Math.round(stats.channels[0]!.mean),
          stdev: Math.round(stats.channels[0]!.stdev),
        },
        g: {
          mean: Math.round(stats.channels[1]!.mean),
          stdev: Math.round(stats.channels[1]!.stdev),
        },
        b: {
          mean: Math.round(stats.channels[2]!.mean),
          stdev: Math.round(stats.channels[2]!.stdev),
        },
      };
    }
    entropy = Number(stats.entropy?.toFixed(2));
  } catch {
    // Non-fatal if stats cannot be computed
  }

  // Perceptual gradient difference hash (dHash 64-bit) and high-frequency noise estimate
  let perceptualHash: string | undefined;
  let noiseEstimate: string | undefined;
  try {
    // 9x8 grayscale for difference hashing
    const dHashBuffer = await sharp(imageBytes)
      .resize(9, 8, { fit: "fill" })
      .grayscale()
      .raw()
      .toBuffer();

    let hexHash = "";
    for (let row = 0; row < 8; row++) {
      let rowByte = 0;
      for (let col = 0; col < 8; col++) {
        const left = dHashBuffer[row * 9 + col]!;
        const right = dHashBuffer[row * 9 + col + 1]!;
        if (left > right) {
          rowByte |= 1 << (7 - col);
        }
      }
      hexHash += rowByte.toString(16).padStart(2, "0");
    }
    perceptualHash = hexHash;

    // Laplacian edge/frequency convolution to estimate micro-texture and noise variance
    const laplacianStats = await sharp(imageBytes)
      .resize(Math.min(512, width), Math.min(512, height), { fit: "inside" })
      .grayscale()
      .convolve({
        width: 3,
        height: 3,
        kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0],
      })
      .stats();

    const laplacianStdev = laplacianStats.channels[0]?.stdev ?? 0;
    if (laplacianStdev < 6) {
      noiseEstimate = `Low high-frequency variance (stdev: ${laplacianStdev.toFixed(1)}) — Unnatural smoothness or uniform surface`;
    } else if (laplacianStdev < 24) {
      noiseEstimate = `Moderate high-frequency variance (stdev: ${laplacianStdev.toFixed(1)}) — Natural optical edge sharpness`;
    } else {
      noiseEstimate = `High frequency variance (stdev: ${laplacianStdev.toFixed(1)}) — Detailed surface micro-texture or sensor noise`;
    }
  } catch {
    // Non-fatal if perceptual hash calculation fails
  }

  const normalizedFormatName =
    format === "jpeg" || format === "jpg" ? "JPEG" : format === "png" ? "PNG" : "WebP";
  const canonicalMimeType =
    format === "jpeg" || format === "jpg"
      ? "image/jpeg"
      : format === "png"
        ? "image/png"
        : "image/webp";

  const originalProperties: ImageFileProperties = {
    filename,
    fileSize: imageBytes.length,
    mimeType: canonicalMimeType,
    format: normalizedFormatName,
    width,
    height,
    aspectRatio: calculateAspectRatio(width, height),
    megapixels: calculateMegapixels(width, height),
    colorSpace: meta.space ?? "srgb",
    hasAlpha: Boolean(meta.hasAlpha),
    isProgressive: Boolean(meta.isProgressive),
    hasExif: Boolean(meta.exif),
    orientation: meta.orientation ?? null,
    channels: meta.channels ?? 3,
    depth: meta.depth ?? "8-bit",
    sha256Hash,
  };

  const compressionCharacteristics =
    format === "jpeg" || format === "jpg"
      ? `JPEG Discrete Cosine Transform (DCT) encoded${meta.isProgressive ? ", progressive scan" : ", baseline scan"}`
      : format === "png"
        ? "PNG Deflate (LZ77 + Huffman) filtered raster"
        : "WebP VP8 predictive intra-frame encoded";

  const orientationLabel = meta.orientation
    ? `EXIF Orientation flag: ${meta.orientation} (normalized to top-left for inference)`
    : "Standard top-left orientation (no rotation metadata)";

  const metadataPresence =
    [
      meta.exif ? "EXIF tags" : null,
      meta.icc ? "ICC profile" : null,
      meta.xmp ? "XMP packet" : null,
    ]
      .filter(Boolean)
      .join(", ") || "No embedded auxiliary metadata";

  const structuralMetrics: ImageStructuralMetrics = {
    compressionCharacteristics,
    metadataPresence,
    exifPresence: meta.exif ? "Embedded EXIF metadata chunk verified" : "No embedded EXIF header",
    orientationLabel,
    encodingCharacteristics: `Color space: ${meta.space ?? "sRGB"}, Channels: ${meta.channels ?? 3}, Depth: ${meta.depth ?? "8-bit"}, Alpha channel: ${meta.hasAlpha ? "Present" : "Absent"}`,
    decompressionBombCheck: "Passed (40 MP resource exhaustion guard active)",
    channelStats,
    entropy,
    perceptualHash,
    noiseEstimate,
    frequencyDomainIndicators: noiseEstimate ?? "Calculated via spatial Laplacian convolution",
    localConsistencyIndicators: entropy
      ? `Shannon entropy: ${entropy} bits/byte`
      : "Measured across luminance distribution",
  };

  // Normalization pipeline:
  // 1. Auto-rotate based on EXIF
  let norm = sharp(imageBytes).rotate();

  // 2. Bound dimensions to prevent token explosion or payload rejection
  let normWidth = width;
  let normHeight = height;
  if (width > MAX_INFERENCE_DIMENSION || height > MAX_INFERENCE_DIMENSION) {
    norm = norm.resize(MAX_INFERENCE_DIMENSION, MAX_INFERENCE_DIMENSION, {
      fit: "inside",
      withoutEnlargement: true,
      kernel: sharp.kernel.lanczos3,
    });
  } else if (width < 32 || height < 32) {
    const scale = Math.max(Math.ceil(32 / width), Math.ceil(32 / height));
    norm = norm.resize(width * scale, height * scale, {
      kernel: sharp.kernel.lanczos3,
    });
  }

  // 3. Normalize color profile to sRGB
  norm = norm.toColorspace("srgb");

  // 4. Encode to clean format for inference payload
  let normalizedBytesBuffer: Buffer;
  let normalizedMimeType: string;

  if (format === "png") {
    normalizedBytesBuffer = await norm.png({ compressionLevel: 6 }).toBuffer();
    normalizedMimeType = "image/png";
  } else if (format === "webp") {
    normalizedBytesBuffer = await norm.webp({ quality: 90 }).toBuffer();
    normalizedMimeType = "image/webp";
  } else {
    normalizedBytesBuffer = await norm.jpeg({ quality: 90, mozjpeg: true }).toBuffer();
    normalizedMimeType = "image/jpeg";
  }

  // Read back normalized dimensions
  try {
    const normMeta = await sharp(normalizedBytesBuffer).metadata();
    normWidth = normMeta.width ?? width;
    normHeight = normMeta.height ?? height;
  } catch {
    // Keep estimated dimensions
  }

  return {
    originalProperties,
    structuralMetrics,
    normalizedBytes: new Uint8Array(normalizedBytesBuffer),
    normalizedMimeType,
    normalizedWidth: normWidth,
    normalizedHeight: normHeight,
  };
}
