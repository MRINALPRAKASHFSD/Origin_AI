import type { Metadata, Sharp } from "sharp";
import { validateFilePrefix, validateFileTail, FileValidationError } from "./file-validation";
import {
  calculateAspectRatio,
  calculateMegapixels,
  type AnalysisStatus,
  type AnomalyDetectionReport,
  type ContentModalityAssessment,
  type ImageFileProperties,
  type ImageStructuralMetrics,
  type MetricApplicabilityEntry,
  type MetricProvenanceRecord,
} from "./image-analysis";
import {
  analyzeDecodedPixels,
  detectLocalAnomalies,
  evaluateMetricApplicability,
} from "./image-metrics";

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
  contentModality?: ContentModalityAssessment;
  metricApplicability?: Record<string, MetricApplicabilityEntry>;
  measuredMetrics?: MetricProvenanceRecord[];
  anomalyDetection?: AnomalyDetectionReport;
  normalizedBytes: Uint8Array;
  normalizedMimeType: string;
  normalizedWidth: number;
  normalizedHeight: number;
}

export const MAX_INFERENCE_DIMENSION = 2048;
export const MAX_INFERENCE_BYTES = 1_500_000;

type SharpFactory = ((
  input?: Uint8Array | Buffer,
  options?: { failOn?: "none" | "truncated" | "error" | "warning"; limitInputPixels?: number },
) => Sharp) & {
  kernel?: { lanczos3?: unknown };
};

let sharpLoader: Promise<SharpFactory | null> | undefined;

export async function loadSharp(): Promise<SharpFactory | null> {
  if (!sharpLoader) {
    sharpLoader = import("sharp")
      .then((mod) => {
        const fn = (mod.default ?? mod) as unknown as SharpFactory;
        return typeof fn === "function" ? fn : null;
      })
      .catch(() => null);
  }
  return sharpLoader;
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const digestInput = new Uint8Array(bytes.byteLength);
  digestInput.set(bytes);
  const hashBuffer = await crypto.subtle.digest("SHA-256", digestInput);
  return Array.from(new Uint8Array(hashBuffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

function normalizeFormatLabel(format: string): {
  normalizedFormatName: string;
  canonicalMimeType: string;
} {
  if (format === "jpeg" || format === "jpg") {
    return { normalizedFormatName: "JPEG", canonicalMimeType: "image/jpeg" };
  }
  if (format === "png") {
    return { normalizedFormatName: "PNG", canonicalMimeType: "image/png" };
  }
  return { normalizedFormatName: "WebP", canonicalMimeType: "image/webp" };
}

function inspectWithoutSharp(
  imageBytes: Uint8Array,
  claimedMimeType: string,
  filename: string,
  sha256Hash: string,
): NormalizedImageOutput {
  let prefix: { verifiedMimeType: string; width?: number; height?: number };
  try {
    prefix = validateFilePrefix({ bytes: imageBytes, contentType: claimedMimeType });
    validateFileTail({
      bytes: imageBytes,
      contentType: claimedMimeType,
      totalSize: imageBytes.length,
    });
  } catch (err) {
    if (err instanceof FileValidationError) {
      if (err.code === "unsupported_type" || err.code === "unsupported_kind") {
        throw new UnsupportedImageInputError();
      }
      if (err.code === "image_dimensions_exceeded") {
        throw new ImageValidationError(err.message);
      }
    }
    throw new CorruptImageError(
      "The uploaded image could not be decoded. Please upload a valid image file.",
    );
  }

  const width = prefix.width ?? 0;
  const height = prefix.height ?? 0;
  if (width <= 0 || height <= 0) {
    throw new CorruptImageError(
      "The uploaded image could not be decoded. Missing valid raster dimensions.",
    );
  }

  const formatKey =
    prefix.verifiedMimeType === "image/png"
      ? "png"
      : prefix.verifiedMimeType === "image/webp"
        ? "webp"
        : "jpeg";
  const { normalizedFormatName, canonicalMimeType } = normalizeFormatLabel(formatKey);
  const applicability = evaluateMetricApplicability("unknown", {
    hasExif: false,
    hasPixelAccess: false,
    width,
    height,
    edgeDensity: null,
  });
  const anomalyDetection = detectLocalAnomalies(
    new Float64Array(0),
    0,
    0,
    width,
    height,
    applicability["local_anomaly_detection"]!,
  );

  return {
    originalProperties: {
      filename,
      fileSize: imageBytes.length,
      mimeType: canonicalMimeType,
      format: normalizedFormatName,
      width,
      height,
      aspectRatio: calculateAspectRatio(width, height),
      megapixels: calculateMegapixels(width, height),
      colorSpace: "unverified",
      colorProfile: null,
      hasAlpha: formatKey === "png" || formatKey === "webp" ? undefined : false,
      hasMeaningfulTransparency: undefined,
      channels: formatKey === "png" ? 4 : 3,
      depth: "8-bit",
      sha256Hash,
    },
    structuralMetrics: {
      compressionCharacteristics:
        formatKey === "jpeg"
          ? "JPEG Discrete Cosine Transform (DCT) encoded"
          : formatKey === "png"
            ? "PNG Deflate (LZ77 + Huffman) filtered raster"
            : "WebP VP8 predictive intra-frame encoded",
      metadataPresence: "Header-inspected only (pixel decoder unavailable)",
      exifPresence: "Not parsed in edge header-only fallback",
      orientationLabel: "Header-inspected orientation",
      encodingCharacteristics: `Format: ${normalizedFormatName}, Color profile: unverified`,
      decompressionBombCheck: "Passed (40 MP header bounds check active)",
      frequencyDomainIndicators: "Not measured — 2D-FFT spectral instrumentation not implemented",
      frequencyDomainStatus: "not_measured",
      localConsistencyIndicators:
        "Not measured — raw raster decoding unavailable in current runtime",
    },
    contentModality: {
      detectedClass: "unknown",
      confidence: "low",
      indicators: ["Raw pixel decoder unavailable in edge runtime"],
      rationale: "Modality classification requires decoded raster statistics.",
    },
    metricApplicability: applicability,
    anomalyDetection,
    normalizedBytes: imageBytes,
    normalizedMimeType: canonicalMimeType,
    normalizedWidth: width,
    normalizedHeight: height,
  };
}

export async function inspectAndNormalizeImage(input: {
  imageBytes: Uint8Array;
  claimedMimeType: string;
  filename: string;
}): Promise<NormalizedImageOutput> {
  const { imageBytes, claimedMimeType, filename } = input;

  if (!imageBytes || imageBytes.length === 0) {
    throw new ImageValidationError("The selected image is empty (0 bytes).");
  }

  const sha256Hash = await computeSha256Hex(imageBytes);
  const sharp = await loadSharp();
  if (!sharp) {
    return inspectWithoutSharp(imageBytes, claimedMimeType, filename, sha256Hash);
  }

  // Decompression bomb & resource exhaustion protection (bound to max 40 MP)
  const sharpInstance = sharp(imageBytes, { failOn: "error", limitInputPixels: 40_000_000 });
  let meta: Metadata;
  try {
    meta = await sharpInstance.metadata();
  } catch {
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

  // Decode bounded sRGB analysis raster for deterministic metric computation
  const displayWidth = meta.orientation && meta.orientation >= 5 ? height : width;
  const displayHeight = meta.orientation && meta.orientation >= 5 ? width : height;
  const analysisTargetW = Math.min(512, displayWidth);
  const analysisTargetH = Math.min(512, displayHeight);

  let computedMetrics: ReturnType<typeof analyzeDecodedPixels> | undefined;
  try {
    let analysisPipe = sharp(imageBytes)
      .rotate()
      .resize(analysisTargetW, analysisTargetH, {
        fit: "inside",
        withoutEnlargement: true,
        kernel: "lanczos3",
      })
      .toColorspace("srgb");

    analysisPipe = meta.hasAlpha ? analysisPipe.ensureAlpha() : analysisPipe.removeAlpha();
    const { data: rawPixels, info } = await analysisPipe
      .raw()
      .toBuffer({ resolveWithObject: true });

    const channels = info.channels === 4 ? 4 : 3;
    const preprocessingNote =
      displayWidth > 512 || displayHeight > 512
        ? `EXIF auto-rotate, sRGB colorspace normalization, Lanczos3 resize to ${info.width}x${info.height}`
        : `EXIF auto-rotate, sRGB colorspace normalization (native ${info.width}x${info.height})`;

    computedMetrics = analyzeDecodedPixels({
      pixels: new Uint8Array(rawPixels),
      width: info.width,
      height: info.height,
      channels,
      originalWidth: displayWidth,
      originalHeight: displayHeight,
      hasExif: Boolean(meta.exif),
      declaredAlpha: Boolean(meta.hasAlpha),
      preprocessing: preprocessingNote,
    });
  } catch {
    // Non-fatal if analysis raster fails
  }

  // Perceptual gradient difference hash (dHash 64-bit)
  let perceptualHash: string | undefined;
  try {
    const dHashBuffer = await sharp(imageBytes)
      .rotate()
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

  const colorProfile = meta.icc
    ? `${meta.space ?? "srgb"} (ICC embedded)`
    : meta.space
      ? `${meta.space} (untagged/default)`
      : null;

  const originalProperties: ImageFileProperties = {
    filename,
    fileSize: imageBytes.length,
    mimeType: canonicalMimeType,
    format: normalizedFormatName,
    width,
    height,
    aspectRatio: calculateAspectRatio(width, height),
    megapixels: calculateMegapixels(width, height),
    colorSpace: meta.space ?? "untagged",
    colorProfile,
    hasAlpha: Boolean(meta.hasAlpha),
    hasMeaningfulTransparency: computedMetrics?.hasMeaningfulTransparency ?? false,
    transparentPixelRatio: computedMetrics?.transparentPixelRatio ?? 0,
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
        ? `PNG Deflate (LZ77 + Huffman) filtered raster${meta.isProgressive ? ", Adam7 interlaced" : ""}`
        : "WebP VP8/VP8L predictive intra-frame encoded";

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

  const channelStats: ImageStructuralMetrics["channelStats"] | undefined = computedMetrics
    ? {
        r: {
          mean: computedMetrics.r.mean,
          stdev: computedMetrics.r.stdev,
          entropy: computedMetrics.r.entropy,
        },
        g: {
          mean: computedMetrics.g.mean,
          stdev: computedMetrics.g.stdev,
          entropy: computedMetrics.g.entropy,
        },
        b: {
          mean: computedMetrics.b.mean,
          stdev: computedMetrics.b.stdev,
          entropy: computedMetrics.b.entropy,
        },
      }
    : undefined;

  const noiseEstimate =
    computedMetrics && computedMetrics.laplacianStdDev !== null
      ? `Spatial 3x3 Laplacian σ=${computedMetrics.laplacianStdDev} (var=${computedMetrics.laplacianVariance}) — measures spatial edge/detail energy only (not isolated sensor noise or authorship)`
      : undefined;

  const spectralMetrics =
    computedMetrics?.spectralMetrics.status === "measured"
      ? {
          highFreqEnergyRatio: computedMetrics.spectralMetrics.highFreqEnergyRatio,
          spectralRollOff: computedMetrics.spectralMetrics.spectralRollOff,
          azimuthalPeakRatio: computedMetrics.spectralMetrics.azimuthalPeakRatio,
          patchSize: computedMetrics.spectralMetrics.patchSize,
        }
      : undefined;

  const noiseResidualMetrics =
    computedMetrics?.noiseResidualMetrics.status === "measured"
      ? {
          residualVariance: computedMetrics.noiseResidualMetrics.residualVariance,
          residualStdDev: computedMetrics.noiseResidualMetrics.residualStdDev,
          residualKurtosis: computedMetrics.noiseResidualMetrics.residualKurtosis,
        }
      : undefined;

  const frequencyDomainStatus =
    computedMetrics?.spectralMetrics.status === "measured" ? "measured" : "not_measured";

  const frequencyDomainIndicators =
    frequencyDomainStatus === "measured" && spectralMetrics
      ? `2D-FFT (${spectralMetrics.patchSize}x${spectralMetrics.patchSize} Hann-windowed): HF energy ratio=${spectralMetrics.highFreqEnergyRatio}, roll-off=${spectralMetrics.spectralRollOff}, peak ratio=${spectralMetrics.azimuthalPeakRatio}`
      : computedMetrics?.spectralMetrics.status === "insufficient_data"
        ? "Not measured — image smaller than 64x64 patch minimum for 2D-FFT"
        : "Not measured — 2D-FFT spectral instrumentation unavailable";

  const structuralMetrics: ImageStructuralMetrics = {
    compressionCharacteristics,
    metadataPresence,
    exifPresence: meta.exif ? "Embedded EXIF metadata chunk verified" : "No embedded EXIF header",
    orientationLabel,
    encodingCharacteristics: `Color profile: ${colorProfile ?? "untagged"}, Channels: ${meta.channels ?? 3}, Depth: ${meta.depth ?? "8-bit"}, Alpha: ${meta.hasAlpha ? (computedMetrics?.hasMeaningfulTransparency ? `Present (${((computedMetrics.transparentPixelRatio ?? 0) * 100).toFixed(1)}% non-opaque)` : "Present (all-opaque)") : "Absent"}`,
    decompressionBombCheck: "Passed (40 MP resource exhaustion guard active)",
    channelStats,
    entropy: computedMetrics?.luminanceEntropy,
    luminanceEntropy: computedMetrics?.luminanceEntropy,
    laplacianVariance: computedMetrics?.laplacianVariance ?? undefined,
    laplacianStdDev: computedMetrics?.laplacianStdDev ?? undefined,
    edgeDensity: computedMetrics?.edgeDensity ?? undefined,
    axisAlignedEdgeRatio: computedMetrics?.axisAlignedEdgeRatio ?? undefined,
    flatBlockRatio: computedMetrics?.flatBlockRatio,
    quantizedColorCount: computedMetrics?.quantizedColorCount,
    highLuminanceRatio: computedMetrics?.highLuminanceRatio,
    histogramStats: computedMetrics
      ? {
          dynamicRange: computedMetrics.dynamicRange,
          clippedBlackRatio: computedMetrics.clippedBlackRatio,
          clippedWhiteRatio: computedMetrics.clippedWhiteRatio,
        }
      : undefined,
    perceptualHash,
    noiseEstimate,
    frequencyDomainIndicators,
    frequencyDomainStatus,
    spectralMetrics,
    noiseResidualMetrics,
    localConsistencyIndicators: computedMetrics
      ? `Luminance Shannon entropy: ${computedMetrics.luminanceEntropy} bits/px; 16x16 flat-block ratio: ${(computedMetrics.flatBlockRatio * 100).toFixed(1)}%`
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
      kernel: "lanczos3",
    });
  } else if (width < 32 || height < 32) {
    const scale = Math.max(Math.ceil(32 / width), Math.ceil(32 / height));
    norm = norm.resize(width * scale, height * scale, {
      kernel: "lanczos3",
    });
  }

  // 3. Normalize color profile to sRGB
  norm = norm.toColorspace("srgb");

  // 4. Encode to clean format for inference payload, keeping size bounded for fast gateway upload
  let normalizedBytesBuffer: Buffer;
  let normalizedMimeType: string;

  if (format === "png") {
    normalizedBytesBuffer = await norm.clone().png({ compressionLevel: 6 }).toBuffer();
    normalizedMimeType = "image/png";
    if (normalizedBytesBuffer.length > MAX_INFERENCE_BYTES) {
      normalizedBytesBuffer = await norm.clone().png({ compressionLevel: 9 }).toBuffer();
    }
    if (normalizedBytesBuffer.length > MAX_INFERENCE_BYTES) {
      normalizedBytesBuffer = await norm
        .clone()
        .flatten({ background: { r: 255, g: 255, b: 255 } })
        .jpeg({ quality: 88, mozjpeg: true })
        .toBuffer();
      normalizedMimeType = "image/jpeg";
    }
  } else if (format === "webp") {
    normalizedBytesBuffer = await norm.clone().webp({ quality: 90 }).toBuffer();
    normalizedMimeType = "image/webp";
    if (normalizedBytesBuffer.length > MAX_INFERENCE_BYTES) {
      normalizedBytesBuffer = await norm.clone().webp({ quality: 78 }).toBuffer();
    }
  } else {
    normalizedBytesBuffer = await norm.clone().jpeg({ quality: 90, mozjpeg: true }).toBuffer();
    normalizedMimeType = "image/jpeg";
    if (normalizedBytesBuffer.length > MAX_INFERENCE_BYTES) {
      normalizedBytesBuffer = await norm.clone().jpeg({ quality: 80, mozjpeg: true }).toBuffer();
    }
  }

  if (normalizedBytesBuffer.length > MAX_INFERENCE_BYTES) {
    normalizedBytesBuffer = await sharp(imageBytes)
      .rotate()
      .resize(1536, 1536, { fit: "inside", withoutEnlargement: true, kernel: "lanczos3" })
      .toColorspace("srgb")
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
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
    ...(computedMetrics
      ? {
          contentModality: computedMetrics.modality,
          metricApplicability: computedMetrics.applicability,
          measuredMetrics: computedMetrics.provenanceRecords,
          anomalyDetection: computedMetrics.anomalyDetection,
        }
      : {}),
    normalizedBytes: new Uint8Array(normalizedBytesBuffer),
    normalizedMimeType,
    normalizedWidth: normWidth,
    normalizedHeight: normHeight,
  };
}
