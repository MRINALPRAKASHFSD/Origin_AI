import type {
  AnomalyDetectionReport,
  ContentModalityAssessment,
  DetectedAnomalyRecord,
  EvidenceTaxonomy,
  ImageContentModality,
  ImageFileProperties,
  MetricApplicabilityEntry,
  MetricApplicabilityStatus,
  MetricProvenanceRecord,
  ScoreSemantics,
} from "./image-analysis";

import {
  defaultCpuComputeBackend,
  type FrequencySpectrum2dResult,
  type NoiseResidualResult,
} from "./forensic-compute";

export const METRIC_ENGINE_VERSION = "3.0.0";
export const ANOMALY_Z_THRESHOLD = 3.5;

export interface PixelAnalysisInput {
  /** Decoded sRGB raw raster buffer (3 channels RGB or 4 channels RGBA) */
  pixels: Uint8Array;
  width: number;
  height: number;
  channels: 3 | 4;
  /** Original image dimensions before analysis grid resizing */
  originalWidth: number;
  originalHeight: number;
  hasExif: boolean;
  /** Whether original image declared an alpha plane */
  declaredAlpha: boolean;
  /** Preprocessing description for provenance */
  preprocessing: string;
}

export interface ChannelHistogramResult {
  mean: number;
  stdev: number;
  entropy: number;
  min: number;
  max: number;
  clippedBlackRatio: number;
  clippedWhiteRatio: number;
}

export interface ComputedPixelMetrics {
  r: ChannelHistogramResult;
  g: ChannelHistogramResult;
  b: ChannelHistogramResult;
  luminanceEntropy: number;
  dynamicRange: number;
  clippedBlackRatio: number;
  clippedWhiteRatio: number;
  hasMeaningfulTransparency: boolean;
  transparentPixelRatio: number;
  laplacianVariance: number | null;
  laplacianStdDev: number | null;
  laplacianMeanAbsEnergy: number | null;
  edgeDensity: number | null;
  axisAlignedEdgeRatio: number | null;
  flatBlockRatio: number;
  quantizedColorCount: number;
  highLuminanceRatio: number;
  nearBinaryRatio: number;
  modality: ContentModalityAssessment;
  applicability: Record<string, MetricApplicabilityEntry>;
  anomalyDetection: AnomalyDetectionReport;
  spectralMetrics: FrequencySpectrum2dResult;
  noiseResidualMetrics: NoiseResidualResult;
  provenanceRecords: MetricProvenanceRecord[];
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Exact Shannon entropy H = -sum(p_i * log2(p_i)) over 256 intensity bins.
 * Returns a deterministic value in [0, 8] bits per pixel.
 */
export function computeShannonEntropy(histogram: ArrayLike<number>, totalCount: number): number {
  if (totalCount <= 0) return 0;
  let entropy = 0;
  for (let i = 0; i < histogram.length; i += 1) {
    const count = histogram[i] ?? 0;
    if (count <= 0) continue;
    const p = count / totalCount;
    entropy -= p * Math.log2(p);
  }
  return roundTo(Math.max(0, Math.min(8, entropy)), 4);
}

/**
 * Computes exact ITU-R BT.709 luminance Y = 0.2126R + 0.7152G + 0.0722B
 * as an unclamped Float64Array, plus channel histograms and alpha transparency stats.
 */
export function extractChannelAndLuminanceStats(
  pixels: Uint8Array,
  width: number,
  height: number,
  channels: 3 | 4,
): {
  r: ChannelHistogramResult;
  g: ChannelHistogramResult;
  b: ChannelHistogramResult;
  luminance: Float64Array;
  luminanceEntropy: number;
  hasMeaningfulTransparency: boolean;
  transparentPixelRatio: number;
  highLuminanceRatio: number;
  nearBinaryRatio: number;
  quantizedColorCount: number;
} {
  const totalPixels = width * height;
  const luminance = new Float64Array(totalPixels);

  const histR = new Uint32Array(256);
  const histG = new Uint32Array(256);
  const histB = new Uint32Array(256);
  const histY = new Uint32Array(256);

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumSqR = 0;
  let sumSqG = 0;
  let sumSqB = 0;

  let minR = 255;
  let minG = 255;
  let minB = 255;
  let maxR = 0;
  let maxG = 0;
  let maxB = 0;

  let blackR = 0;
  let blackG = 0;
  let blackB = 0;
  let whiteR = 0;
  let whiteG = 0;
  let whiteB = 0;

  let nonOpaqueCount = 0;
  let opaqueCount = 0;
  let highLumCount = 0;
  let nearBinaryCount = 0;
  const quantizedBuckets = new Uint8Array(4096);
  let quantizedColorCount = 0;

  for (let i = 0; i < totalPixels; i += 1) {
    const offset = i * channels;
    const r = pixels[offset] ?? 0;
    const g = pixels[offset + 1] ?? 0;
    const b = pixels[offset + 2] ?? 0;
    const a = channels === 4 ? (pixels[offset + 3] ?? 255) : 255;

    if (a < 255) nonOpaqueCount += 1;

    histR[r]! += 1;
    histG[g]! += 1;
    histB[b]! += 1;

    sumR += r;
    sumG += g;
    sumB += b;
    sumSqR += r * r;
    sumSqG += g * g;
    sumSqB += b * b;

    if (r < minR) minR = r;
    if (g < minG) minG = g;
    if (b < minB) minB = b;
    if (r > maxR) maxR = r;
    if (g > maxG) maxG = g;
    if (b > maxB) maxB = b;

    if (r <= 2) blackR += 1;
    if (g <= 2) blackG += 1;
    if (b <= 2) blackB += 1;
    if (r >= 253) whiteR += 1;
    if (g >= 253) whiteG += 1;
    if (b >= 253) whiteB += 1;

    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    luminance[i] = y;
    const yBin = Math.max(0, Math.min(255, Math.round(y)));
    histY[yBin]! += 1;

    if (a >= 16) {
      opaqueCount += 1;
      if (y >= 225) highLumCount += 1;
      if (y <= 70 || y >= 215) nearBinaryCount += 1;
      const bucket = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      if (quantizedBuckets[bucket] === 0) {
        quantizedBuckets[bucket] = 1;
        quantizedColorCount += 1;
      }
    }
  }

  const buildChannel = (
    sum: number,
    sumSq: number,
    hist: Uint32Array,
    min: number,
    max: number,
    black: number,
    white: number,
  ): ChannelHistogramResult => {
    if (totalPixels === 0) {
      return {
        mean: 0,
        stdev: 0,
        entropy: 0,
        min: 0,
        max: 0,
        clippedBlackRatio: 0,
        clippedWhiteRatio: 0,
      };
    }
    const mean = sum / totalPixels;
    const variance = Math.max(0, sumSq / totalPixels - mean * mean);
    return {
      mean: roundTo(mean, 2),
      stdev: roundTo(Math.sqrt(variance), 2),
      entropy: computeShannonEntropy(hist, totalPixels),
      min,
      max,
      clippedBlackRatio: roundTo(black / totalPixels, 4),
      clippedWhiteRatio: roundTo(white / totalPixels, 4),
    };
  };

  const transparentPixelRatio = totalPixels > 0 ? roundTo(nonOpaqueCount / totalPixels, 4) : 0;
  const hasMeaningfulTransparency = transparentPixelRatio >= 0.005;
  const activeCount = Math.max(1, opaqueCount);

  return {
    r: buildChannel(sumR, sumSqR, histR, minR, maxR, blackR, whiteR),
    g: buildChannel(sumG, sumSqG, histG, minG, maxG, blackG, whiteG),
    b: buildChannel(sumB, sumSqB, histB, minB, maxB, blackB, whiteB),
    luminance,
    luminanceEntropy: computeShannonEntropy(histY, totalPixels),
    hasMeaningfulTransparency,
    transparentPixelRatio,
    highLuminanceRatio: roundTo(highLumCount / activeCount, 4),
    nearBinaryRatio: roundTo(nearBinaryCount / activeCount, 4),
    quantizedColorCount,
  };
}

/**
 * Computes exact unclamped discrete 3x3 Laplacian variance on interior pixels:
 * L(x,y) = Y(x-1,y) + Y(x+1,y) + Y(x,y-1) + Y(x,y+1) - 4*Y(x,y).
 * Measures spatial high-frequency detail/sharpness energy, NOT sensor noise alone.
 */
export function computeLaplacianMetrics(
  luminance: Float64Array,
  width: number,
  height: number,
): { variance: number; stdDev: number; meanAbsEnergy: number } | null {
  if (width < 3 || height < 3) return null;
  let count = 0;
  let sum = 0;
  let sumSq = 0;
  let sumAbs = 0;

  for (let y = 1; y < height - 1; y += 1) {
    const row = y * width;
    for (let x = 1; x < width - 1; x += 1) {
      const idx = row + x;
      const lap =
        luminance[idx - 1]! +
        luminance[idx + 1]! +
        luminance[idx - width]! +
        luminance[idx + width]! -
        4 * luminance[idx]!;
      sum += lap;
      sumSq += lap * lap;
      sumAbs += Math.abs(lap);
      count += 1;
    }
  }

  if (count === 0) return null;
  const mean = sum / count;
  const variance = Math.max(0, sumSq / count - mean * mean);
  return {
    variance: roundTo(variance, 2),
    stdDev: roundTo(Math.sqrt(variance), 2),
    meanAbsEnergy: roundTo(sumAbs / count, 2),
  };
}

/**
 * Computes Sobel gradient edge density and axis-aligned edge ratio (horizontal/vertical).
 */
export function computeEdgeMetrics(
  luminance: Float64Array,
  width: number,
  height: number,
  gradientThreshold = 40,
): { edgeDensity: number; axisAlignedEdgeRatio: number } | null {
  if (width < 3 || height < 3) return null;
  let interiorCount = 0;
  let strongEdgeCount = 0;
  let axisAlignedCount = 0;

  for (let y = 1; y < height - 1; y += 1) {
    const prevRow = (y - 1) * width;
    const currRow = y * width;
    const nextRow = (y + 1) * width;
    for (let x = 1; x < width - 1; x += 1) {
      const tl = luminance[prevRow + x - 1]!;
      const tc = luminance[prevRow + x]!;
      const tr = luminance[prevRow + x + 1]!;
      const ml = luminance[currRow + x - 1]!;
      const mr = luminance[currRow + x + 1]!;
      const bl = luminance[nextRow + x - 1]!;
      const bc = luminance[nextRow + x]!;
      const br = luminance[nextRow + x + 1]!;

      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const mag = Math.sqrt(gx * gx + gy * gy) / 4;

      interiorCount += 1;
      if (mag >= gradientThreshold) {
        strongEdgeCount += 1;
        const ax = Math.abs(gx);
        const ay = Math.abs(gy);
        if (ax <= 0.15 * ay || ay <= 0.15 * ax) {
          axisAlignedCount += 1;
        }
      }
    }
  }

  if (interiorCount === 0) return null;
  return {
    edgeDensity: roundTo(strongEdgeCount / interiorCount, 4),
    axisAlignedEdgeRatio: strongEdgeCount > 0 ? roundTo(axisAlignedCount / strongEdgeCount, 4) : 0,
  };
}

/**
 * Computes fraction of 16x16 blocks with flat luminance (stdev < 2.5).
 */
export function computeFlatBlockRatio(
  luminance: Float64Array,
  width: number,
  height: number,
  blockSize = 16,
  flatStdevThreshold = 2.5,
): number {
  const cols = Math.floor(width / blockSize);
  const rows = Math.floor(height / blockSize);
  if (cols === 0 || rows === 0) {
    // Image smaller than one block: evaluate whole image variance
    let sum = 0;
    let sumSq = 0;
    const n = width * height;
    if (n === 0) return 0;
    for (let i = 0; i < n; i += 1) {
      const v = luminance[i]!;
      sum += v;
      sumSq += v * v;
    }
    const mean = sum / n;
    const stdev = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
    return stdev < flatStdevThreshold ? 1 : 0;
  }

  let flatBlocks = 0;
  let totalBlocks = 0;
  const blockPixels = blockSize * blockSize;

  for (let by = 0; by < rows; by += 1) {
    for (let bx = 0; bx < cols; bx += 1) {
      let sum = 0;
      let sumSq = 0;
      const startY = by * blockSize;
      const startX = bx * blockSize;
      for (let dy = 0; dy < blockSize; dy += 1) {
        const rowOffset = (startY + dy) * width + startX;
        for (let dx = 0; dx < blockSize; dx += 1) {
          const v = luminance[rowOffset + dx]!;
          sum += v;
          sumSq += v * v;
        }
      }
      const mean = sum / blockPixels;
      const stdev = Math.sqrt(Math.max(0, sumSq / blockPixels - mean * mean));
      if (stdev < flatStdevThreshold) flatBlocks += 1;
      totalBlocks += 1;
    }
  }

  return totalBlocks > 0 ? roundTo(flatBlocks / totalBlocks, 4) : 0;
}

/**
 * Classifies image content modality from measured pixel structure and container metadata
 * so downstream forensic metrics only apply where their physical assumptions hold.
 */
export function classifyImageModality(features: {
  hasExif: boolean;
  hasMeaningfulTransparency: boolean;
  flatBlockRatio: number;
  quantizedColorCount: number;
  axisAlignedEdgeRatio: number;
  edgeDensity: number;
  highLuminanceRatio: number;
  nearBinaryRatio: number;
  laplacianVariance: number | null;
}): ContentModalityAssessment {
  const {
    hasExif,
    hasMeaningfulTransparency,
    flatBlockRatio,
    quantizedColorCount,
    axisAlignedEdgeRatio,
    edgeDensity,
    highLuminanceRatio,
    nearBinaryRatio,
    laplacianVariance,
  } = features;

  const indicators: string[] = [];

  if (hasMeaningfulTransparency && quantizedColorCount <= 350) {
    indicators.push("Meaningful alpha transparency mask present");
    indicators.push(`Compact quantized color palette (${quantizedColorCount} buckets)`);
    return {
      detectedClass: "vector_graphic",
      confidence: quantizedColorCount <= 120 ? "high" : "medium",
      indicators,
      rationale:
        "Meaningful alpha cutout with compact palette matches vector graphics, icons, or transparent logos rather than optical photography.",
    };
  }

  if (flatBlockRatio >= 0.3 && axisAlignedEdgeRatio >= 0.8 && quantizedColorCount <= 700) {
    indicators.push(
      `Strong axis-aligned UI edge dominance (${(axisAlignedEdgeRatio * 100).toFixed(1)}%)`,
    );
    indicators.push(`Uniform region ratio (${(flatBlockRatio * 100).toFixed(1)}%)`);
    return {
      detectedClass: "screenshot",
      confidence: "high",
      indicators,
      rationale:
        "Predominantly axis-aligned rectangular borders and flat background blocks indicate a screen capture or UI render.",
    };
  }

  if (
    !hasMeaningfulTransparency &&
    highLuminanceRatio >= 0.55 &&
    nearBinaryRatio >= 0.7 &&
    edgeDensity >= 0.02
  ) {
    indicators.push(
      `High page-background luminance ratio (${(highLuminanceRatio * 100).toFixed(1)}%)`,
    );
    indicators.push(
      `Near-bilevel text/paper contrast ratio (${(nearBinaryRatio * 100).toFixed(1)}%)`,
    );
    return {
      detectedClass: "scanned_document",
      confidence: highLuminanceRatio >= 0.7 ? "high" : "medium",
      indicators,
      rationale:
        "Bright page-like background with high-contrast dark strokes indicates a scanned or rasterized document.",
    };
  }

  if (flatBlockRatio >= 0.3 && axisAlignedEdgeRatio >= 0.58 && quantizedColorCount <= 700) {
    indicators.push(
      `Strong axis-aligned UI edge dominance (${(axisAlignedEdgeRatio * 100).toFixed(1)}%)`,
    );
    indicators.push(`Uniform region ratio (${(flatBlockRatio * 100).toFixed(1)}%)`);
    return {
      detectedClass: "screenshot",
      confidence: axisAlignedEdgeRatio >= 0.7 ? "high" : "medium",
      indicators,
      rationale:
        "Axis-aligned rectangular borders and flat background blocks indicate a screen capture or UI render.",
    };
  }

  if (
    (flatBlockRatio >= 0.65 && quantizedColorCount <= 350) ||
    (!hasExif && flatBlockRatio >= 0.48 && quantizedColorCount <= 160) ||
    (!hasExif && quantizedColorCount <= 64 && flatBlockRatio >= 0.25)
  ) {
    if (flatBlockRatio >= 0.25)
      indicators.push(`High uniform block ratio (${(flatBlockRatio * 100).toFixed(1)}%)`);
    indicators.push(`Compact quantized color palette (${quantizedColorCount} buckets)`);
    return {
      detectedClass: "vector_graphic",
      confidence: quantizedColorCount <= 80 || flatBlockRatio >= 0.7 ? "high" : "medium",
      indicators,
      rationale:
        "Dominant flat fills and compact color quantization match vector graphics, badges, diagrams, or logos rather than optical photography.",
    };
  }

  if (
    (flatBlockRatio >= 0.14 && quantizedColorCount > 160 && flatBlockRatio < 0.7) ||
    (axisAlignedEdgeRatio >= 0.3 && quantizedColorCount > 200 && flatBlockRatio >= 0.1)
  ) {
    indicators.push(`Combined continuous-tone palette (${quantizedColorCount} color buckets)`);
    indicators.push(`Graphic/UI flat regions (${(flatBlockRatio * 100).toFixed(1)}%)`);
    return {
      detectedClass: "mixed_media",
      confidence: "medium",
      indicators,
      rationale:
        "Coexistence of rich continuous-tone regions and uniform graphic or typographic bands indicates composited/mixed-media imagery.",
    };
  }

  if (
    (hasExif && flatBlockRatio < 0.45 && axisAlignedEdgeRatio < 0.5) ||
    (flatBlockRatio < 0.14 && quantizedColorCount >= 220 && axisAlignedEdgeRatio < 0.4)
  ) {
    if (hasExif) indicators.push("Embedded EXIF metadata present");
    indicators.push(`Continuous-tone color richness (${quantizedColorCount} color buckets)`);
    indicators.push(`Low flat-block fraction (${(flatBlockRatio * 100).toFixed(1)}%)`);
    return {
      detectedClass: "photograph",
      confidence: hasExif ? "high" : "medium",
      indicators,
      rationale: hasExif
        ? "Continuous tonal distribution with embedded EXIF metadata aligns with photographic capture."
        : "Continuous tonal gradation and low flat-region density resemble photographic imagery (EXIF absent).",
    };
  }

  indicators.push(
    `Low EXIF presence with moderate smooth regions (${(flatBlockRatio * 100).toFixed(1)}% flat)`,
  );
  if (laplacianVariance !== null) {
    indicators.push(`Spatial Laplacian variance: ${laplacianVariance}`);
  }
  return {
    detectedClass: "digital_illustration",
    confidence: "low",
    indicators,
    rationale:
      "Smooth continuous gradients without camera EXIF or UI geometry suggest digital artwork or illustration.",
  };
}

/**
 * Defines modality-aware metric applicability so physical camera assumptions
 * are never applied to non-photographic assets.
 */
export function evaluateMetricApplicability(
  modality: ImageContentModality,
  context: {
    hasExif: boolean;
    hasPixelAccess: boolean;
    width: number;
    height: number;
    edgeDensity: number | null;
  },
): Record<string, MetricApplicabilityEntry> {
  const entries: MetricApplicabilityEntry[] = [];
  const add = (metric: string, status: MetricApplicabilityStatus, reason: string) => {
    entries.push({ metric, status, reason });
  };

  add(
    "metadata_container_properties",
    "applicable",
    "Container headers, dimensions, color depth, and encoding markers are always inspectable.",
  );

  add(
    "channel_statistics",
    context.hasPixelAccess ? "applicable" : "not_measured",
    context.hasPixelAccess
      ? "Computed directly from decoded sRGB pixel channels."
      : "Raw raster decoding unavailable in current runtime.",
  );

  add(
    "shannon_entropy",
    context.hasPixelAccess ? "applicable" : "not_measured",
    context.hasPixelAccess
      ? "Discrete 256-bin Shannon entropy measures pixel intensity distribution for all raster images."
      : "Raw raster decoding unavailable in current runtime.",
  );

  add(
    "laplacian_spatial_variance",
    !context.hasPixelAccess
      ? "not_measured"
      : context.width < 3 || context.height < 3
        ? "insufficient_data"
        : modality === "vector_graphic" || modality === "screenshot"
          ? "partially_applicable"
          : "applicable",
    !context.hasPixelAccess
      ? "Raw raster decoding unavailable in current runtime."
      : modality === "vector_graphic" || modality === "screenshot"
        ? "Measures edge/sharpness transitions only; low interior variance is expected in flat UI or vector fills and does not indicate synthetic generation."
        : "Measures spatial high-frequency detail and edge contrast energy.",
  );

  add(
    "edge_and_boundary_metrics",
    !context.hasPixelAccess
      ? "not_measured"
      : context.width < 3 || context.height < 3
        ? "insufficient_data"
        : "applicable",
    context.hasPixelAccess
      ? "Sobel gradient density and axis alignment apply across all raster structures."
      : "Raw raster decoding unavailable in current runtime.",
  );

  // Camera sensor noise assumptions
  if (modality === "photograph") {
    add(
      "sensor_noise_profile",
      context.hasExif ? "partially_applicable" : "insufficient_data",
      context.hasExif
        ? "Qualitative noise cues may be inspected, but recompression and in-camera denoising limit isolated pixel-level certainty without raw PRNU reference."
        : "Camera EXIF metadata is absent; physical sensor origin cannot be assumed from spatial variance alone.",
    );
  } else if (modality === "mixed_media") {
    add(
      "sensor_noise_profile",
      "partially_applicable",
      "Only photographic sub-regions could carry sensor characteristics; graphic overlays do not.",
    );
  } else {
    add(
      "sensor_noise_profile",
      "not_applicable",
      `Physical camera sensor noise assumptions are invalid for ${modality.replace("_", " ")} imagery.`,
    );
  }

  // Optical depth-of-field / camera focus
  if (modality === "photograph") {
    add(
      "optical_focus_dof",
      "applicable",
      "Optical depth-of-field and focal plane transitions are physically meaningful in photographs.",
    );
  } else if (modality === "mixed_media") {
    add(
      "optical_focus_dof",
      "partially_applicable",
      "Applicable only to photographic sub-regions within a composited layout.",
    );
  } else {
    add(
      "optical_focus_dof",
      "not_applicable",
      `Optical lens focus and depth-of-field are not meaningful for ${modality.replace("_", " ")} content.`,
    );
  }

  // Lighting & shadow physics
  if (
    modality === "photograph" ||
    modality === "digital_illustration" ||
    modality === "mixed_media"
  ) {
    add(
      "lighting_shadow_physics",
      modality === "mixed_media" ? "partially_applicable" : "applicable",
      modality === "mixed_media"
        ? "Evaluated only within depicted 3D scene sub-regions; flat overlays are excluded."
        : "Directional illumination and cast shadows can be visually inspected in 3D scenes.",
    );
  } else {
    add(
      "lighting_shadow_physics",
      "not_applicable",
      `3D physical lighting and shadow consistency do not apply to ${modality.replace("_", " ")} images.`,
    );
  }

  // Perspective geometry
  if (modality === "photograph" || modality === "mixed_media") {
    add(
      "perspective_geometry",
      modality === "mixed_media" ? "partially_applicable" : "applicable",
      "3D perspective and vanishing-line consistency apply when 3D architectural or spatial scenes are present.",
    );
  } else if (modality === "digital_illustration") {
    add(
      "perspective_geometry",
      "partially_applicable",
      "Stylized or non-photorealistic illustrations may intentionally depart from strict linear perspective.",
    );
  } else {
    add(
      "perspective_geometry",
      "not_applicable",
      `Flat ${modality.replace("_", " ")} layouts do not rely on 3D perspective projection.`,
    );
  }

  // Anatomy
  if (
    modality === "scanned_document" ||
    modality === "vector_graphic" ||
    modality === "screenshot"
  ) {
    add(
      "anatomy_proportions",
      "not_applicable",
      `Anatomical proportion checks do not apply to standard ${modality.replace("_", " ")} assets unless human/creature subjects appear.`,
    );
  } else {
    add(
      "anatomy_proportions",
      "partially_applicable",
      "Applicable only when human hands, faces, or creature anatomy are visibly depicted in the scene.",
    );
  }

  // Typography
  if (
    modality === "screenshot" ||
    modality === "scanned_document" ||
    modality === "mixed_media" ||
    (modality === "vector_graphic" && (context.edgeDensity ?? 0) > 0.01)
  ) {
    add(
      "typography_glyphs",
      "applicable",
      "Text/glyph structures are common in this modality; note that legible text does not prove human origin.",
    );
  } else {
    add(
      "typography_glyphs",
      "partially_applicable",
      "Applicable only if visible signage, labels, or embedded typography appear in the image.",
    );
  }

  // Local block anomaly detection
  if (!context.hasPixelAccess) {
    add(
      "local_anomaly_detection",
      "not_measured",
      "Raw raster decoding unavailable in current runtime.",
    );
  } else if (context.width < 64 || context.height < 64) {
    add(
      "local_anomaly_detection",
      "insufficient_data",
      "Image dimensions below 64x64 minimum required for 4x4 block anomaly grid.",
    );
  } else if (
    modality === "vector_graphic" ||
    modality === "screenshot" ||
    modality === "scanned_document"
  ) {
    add(
      "local_anomaly_detection",
      "not_applicable",
      `Block-level entropy/Laplacian outlier checks are suppressed for ${modality.replace("_", " ")} images because sharp UI borders, text glyphs, and flat fills naturally create extreme inter-block variance.`,
    );
  } else {
    add(
      "local_anomaly_detection",
      modality === "mixed_media" ? "partially_applicable" : "applicable",
      modality === "mixed_media"
        ? "Evaluates inter-block entropy and Laplacian variance outliers; composite text/graphic overlays can produce expected block contrast."
        : "Evaluates 4x4 spatial grid blocks using median/MAD modified z-scores for local Laplacian and entropy outliers.",
    );
  }

  if (!context.hasPixelAccess) {
    add(
      "frequency_domain_2d_fft",
      "not_measured",
      "Raw raster decoding unavailable in current runtime.",
    );
  } else if (context.width < 64 || context.height < 64) {
    add(
      "frequency_domain_2d_fft",
      "insufficient_data",
      "Image dimensions below 64x64 minimum required for 2D Radix-2 FFT spectral patch.",
    );
  } else {
    add(
      "frequency_domain_2d_fft",
      modality === "vector_graphic" || modality === "screenshot"
        ? "partially_applicable"
        : "applicable",
      "64x64 Hann-windowed 2D Radix-2 FFT azimuthal radial energy profile measured on luminance.",
    );
  }

  if (!context.hasPixelAccess) {
    add(
      "noise_residual_srm",
      "not_measured",
      "Raw raster decoding unavailable in current runtime.",
    );
  } else if (context.width < 8 || context.height < 8) {
    add(
      "noise_residual_srm",
      "insufficient_data",
      "Image dimensions below 8x8 minimum for high-pass residual extraction.",
    );
  } else {
    add(
      "noise_residual_srm",
      modality === "vector_graphic" || modality === "screenshot"
        ? "partially_applicable"
        : "applicable",
      "3x3 SRM-style 2nd-order high-pass residual variance & kurtosis (does not isolate camera PRNU).",
    );
  }

  add(
    "sensor_prnu_fingerprint",
    "not_measured",
    "Camera-model PRNU / fixed-pattern noise reference fingerprinting is not implemented.",
  );

  return Object.fromEntries(entries.map((e) => [e.metric, e]));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

/**
 * Reproducible computational local anomaly detector using a 4x4 grid of
 * block Shannon entropy and discrete 3x3 Laplacian variance with Median/MAD modified z-scores.
 */
export function detectLocalAnomalies(
  luminance: Float64Array,
  width: number,
  height: number,
  originalWidth: number,
  originalHeight: number,
  applicability: MetricApplicabilityEntry,
): AnomalyDetectionReport {
  const method =
    "4x4 spatial grid block Shannon entropy and discrete 3x3 Laplacian variance with Median/MAD modified z-score";

  if (applicability.status === "not_applicable") {
    return {
      status: "not_applicable",
      method,
      gridSize: "4x4",
      thresholdUsed: ANOMALY_Z_THRESHOLD,
      totalBlocksEvaluated: 0,
      anomalyCount: 0,
      anomalies: [],
      limitations: [applicability.reason],
      reason: applicability.reason,
    };
  }

  if (
    applicability.status === "not_measured" ||
    applicability.status === "insufficient_data" ||
    width < 64 ||
    height < 64
  ) {
    return {
      status: "unavailable",
      method,
      gridSize: "4x4",
      thresholdUsed: ANOMALY_Z_THRESHOLD,
      totalBlocksEvaluated: 0,
      anomalyCount: 0,
      anomalies: [],
      limitations: [applicability.reason],
      reason: applicability.reason,
    };
  }

  const gridCols = 4;
  const gridRows = 4;
  const blockW = Math.floor(width / gridCols);
  const blockH = Math.floor(height / gridRows);

  interface BlockStat {
    row: number;
    col: number;
    x: number;
    y: number;
    w: number;
    h: number;
    entropy: number;
    lapVar: number;
  }

  const blocks: BlockStat[] = [];

  for (let r = 0; r < gridRows; r += 1) {
    for (let c = 0; c < gridCols; c += 1) {
      const startX = c * blockW;
      const startY = r * blockH;
      const endX = c === gridCols - 1 ? width : startX + blockW;
      const endY = r === gridRows - 1 ? height : startY + blockH;
      const w = endX - startX;
      const h = endY - startY;

      const hist = new Uint32Array(256);
      let pixCount = 0;
      for (let y = startY; y < endY; y += 1) {
        const rowOff = y * width;
        for (let x = startX; x < endX; x += 1) {
          const bin = Math.max(0, Math.min(255, Math.round(luminance[rowOff + x]!)));
          hist[bin]! += 1;
          pixCount += 1;
        }
      }
      const entropy = computeShannonEntropy(hist, pixCount);

      let lapCount = 0;
      let lapSum = 0;
      let lapSumSq = 0;
      for (let y = Math.max(1, startY); y < Math.min(height - 1, endY); y += 1) {
        const rowOff = y * width;
        for (let x = Math.max(1, startX); x < Math.min(width - 1, endX); x += 1) {
          const idx = rowOff + x;
          const lap =
            luminance[idx - 1]! +
            luminance[idx + 1]! +
            luminance[idx - width]! +
            luminance[idx + width]! -
            4 * luminance[idx]!;
          lapSum += lap;
          lapSumSq += lap * lap;
          lapCount += 1;
        }
      }
      const lapMean = lapCount > 0 ? lapSum / lapCount : 0;
      const lapVar = lapCount > 0 ? Math.max(0, lapSumSq / lapCount - lapMean * lapMean) : 0;

      blocks.push({ row: r, col: c, x: startX, y: startY, w, h, entropy, lapVar });
    }
  }

  const entropies = blocks.map((b) => b.entropy);
  const lapVars = blocks.map((b) => b.lapVar);

  const medEntropy = median(entropies);
  const medLapVar = median(lapVars);

  const madEntropy = Math.max(
    0.35,
    1.4826 * median(entropies.map((v) => Math.abs(v - medEntropy))),
  );
  const madLapVar = Math.max(20, 1.4826 * median(lapVars.map((v) => Math.abs(v - medLapVar))));

  const anomalies: DetectedAnomalyRecord[] = [];
  const scaleX = originalWidth / width;
  const scaleY = originalHeight / height;

  for (const b of blocks) {
    const zLap = (b.lapVar - medLapVar) / madLapVar;
    const zEnt = (b.entropy - medEntropy) / madEntropy;

    const normBox: [number, number, number, number] = [
      roundTo(b.x / width, 3),
      roundTo(b.y / height, 3),
      roundTo((b.x + b.w) / width, 3),
      roundTo((b.y + b.h) / height, 3),
    ];
    const origBox = {
      x: Math.round(b.x * scaleX),
      y: Math.round(b.y * scaleY),
      width: Math.round(b.w * scaleX),
      height: Math.round(b.h * scaleY),
      normalized: normBox,
    };
    const regionLabel = `Grid Cell (Row ${b.row + 1}/4, Col ${b.col + 1}/4)`;

    if (zLap >= ANOMALY_Z_THRESHOLD && b.lapVar >= 50 && b.lapVar >= medLapVar * 3) {
      const severity = zLap >= 6 ? "high" : zLap >= 4.5 ? "medium" : "low";
      anomalies.push({
        id: `ANOM-LAP-R${b.row + 1}C${b.col + 1}`,
        category: "local_laplacian_spike",
        location: regionLabel,
        boundingBox: origBox,
        detectionMethod: "Blockwise 3x3 Laplacian variance Median/MAD z-score",
        rawScore: roundTo(b.lapVar, 2),
        normalizedScore: roundTo(zLap, 2),
        thresholdUsed: ANOMALY_Z_THRESHOLD,
        severity,
        confidence: applicability.status === "partially_applicable" ? "low" : "medium",
        metricProvenance: "derived:laplacian_spatial_variance",
        explanation: `Local Laplacian variance (${roundTo(b.lapVar, 1)}) exceeds grid median (${roundTo(medLapVar, 1)}) by z=${roundTo(zLap, 2)}; reflects abrupt localized edge/detail density (could arise from sharp foreground detail, text overlay, or compositing).`,
      });
    } else if (zEnt <= -ANOMALY_Z_THRESHOLD && medEntropy >= 3.5 && b.entropy <= medEntropy - 2.0) {
      const absZ = Math.abs(zEnt);
      const severity = absZ >= 6 ? "high" : absZ >= 4.5 ? "medium" : "low";
      anomalies.push({
        id: `ANOM-ENT-R${b.row + 1}C${b.col + 1}`,
        category: "local_entropy_drop",
        location: regionLabel,
        boundingBox: origBox,
        detectionMethod: "Blockwise Shannon entropy Median/MAD z-score",
        rawScore: roundTo(b.entropy, 3),
        normalizedScore: roundTo(zEnt, 2),
        thresholdUsed: -ANOMALY_Z_THRESHOLD,
        severity,
        confidence: applicability.status === "partially_applicable" ? "low" : "medium",
        metricProvenance: "derived:shannon_entropy",
        explanation: `Local Shannon entropy (${roundTo(b.entropy, 2)} bits/px) drops sharply below grid median (${roundTo(medEntropy, 2)} bits/px, z=${roundTo(zEnt, 2)}); indicates localized uniform/flat region relative to surrounding texture.`,
      });
    }
  }

  return {
    status: "completed",
    method,
    gridSize: `${gridRows}x${gridCols}`,
    thresholdUsed: ANOMALY_Z_THRESHOLD,
    totalBlocksEvaluated: blocks.length,
    anomalyCount: anomalies.length,
    anomalies,
    limitations: [
      "Spatial block outliers detect statistical inhomogeneity (e.g. uniform sky vs textured foliage or graphic overlays), which alone does not establish AI generation or manipulation.",
      ...(applicability.status === "partially_applicable" ? [applicability.reason] : []),
    ],
  };
}

/**
 * Computes all deterministic pixel metrics, modality classification, applicability matrix,
 * computational anomalies, and provenance records from decoded sRGB pixels.
 */
export function analyzeDecodedPixels(input: PixelAnalysisInput): ComputedPixelMetrics {
  const computedAt = new Date().toISOString();
  const channelStats = extractChannelAndLuminanceStats(
    input.pixels,
    input.width,
    input.height,
    input.channels,
  );
  const laplacian = computeLaplacianMetrics(channelStats.luminance, input.width, input.height);
  const edges = computeEdgeMetrics(channelStats.luminance, input.width, input.height);
  const flatBlockRatio = computeFlatBlockRatio(channelStats.luminance, input.width, input.height);

  const dynamicRange = Math.max(
    channelStats.r.max - channelStats.r.min,
    channelStats.g.max - channelStats.g.min,
    channelStats.b.max - channelStats.b.min,
  );
  const clippedBlackRatio = roundTo(
    (channelStats.r.clippedBlackRatio +
      channelStats.g.clippedBlackRatio +
      channelStats.b.clippedBlackRatio) /
      3,
    4,
  );
  const clippedWhiteRatio = roundTo(
    (channelStats.r.clippedWhiteRatio +
      channelStats.g.clippedWhiteRatio +
      channelStats.b.clippedWhiteRatio) /
      3,
    4,
  );

  const modality = classifyImageModality({
    hasExif: input.hasExif,
    hasMeaningfulTransparency: channelStats.hasMeaningfulTransparency,
    flatBlockRatio,
    quantizedColorCount: channelStats.quantizedColorCount,
    axisAlignedEdgeRatio: edges?.axisAlignedEdgeRatio ?? 0,
    edgeDensity: edges?.edgeDensity ?? 0,
    highLuminanceRatio: channelStats.highLuminanceRatio,
    nearBinaryRatio: channelStats.nearBinaryRatio,
    laplacianVariance: laplacian?.variance ?? null,
  });

  const applicability = evaluateMetricApplicability(modality.detectedClass, {
    hasExif: input.hasExif,
    hasPixelAccess: true,
    width: input.width,
    height: input.height,
    edgeDensity: edges?.edgeDensity ?? null,
  });

  const anomalyDetection = detectLocalAnomalies(
    channelStats.luminance,
    input.width,
    input.height,
    input.originalWidth,
    input.originalHeight,
    applicability["local_anomaly_detection"]!,
  );

  const spectralMetrics = defaultCpuComputeBackend.computeFrequencySpectrum2d(
    channelStats.luminance,
    input.width,
    input.height,
  );
  const noiseResidualMetrics = defaultCpuComputeBackend.computeNoiseResidual(
    channelStats.luminance,
    input.width,
    input.height,
  );

  const inputDesc = `${input.width}x${input.height} decoded sRGB raster (${input.channels}ch)`;

  const provenanceRecords: MetricProvenanceRecord[] = [
    {
      name: "luminance_shannon_entropy",
      version: METRIC_ENGINE_VERSION,
      method: "Discrete 256-bin Shannon entropy (-sum p*log2(p)) on ITU-R BT.709 luminance",
      inputRepresentation: inputDesc,
      preprocessing: input.preprocessing,
      computedAt,
      value: channelStats.luminanceEntropy,
      unit: "bits/pixel",
      applicability: applicability["shannon_entropy"]!.status,
      applicabilityReason: applicability["shannon_entropy"]!.reason,
      limitations: [
        "Global histogram entropy ignores spatial pixel arrangement.",
        "Re-quantization or lossy compression alters bin frequencies.",
      ],
      provenance: "derived",
    },
    {
      name: "channel_statistics_rgb",
      version: METRIC_ENGINE_VERSION,
      method: "Population mean, standard deviation, and per-channel Shannon entropy",
      inputRepresentation: inputDesc,
      preprocessing: input.preprocessing,
      computedAt,
      value: `R(${channelStats.r.mean}/${channelStats.r.stdev}) G(${channelStats.g.mean}/${channelStats.g.stdev}) B(${channelStats.b.mean}/${channelStats.b.stdev})`,
      unit: "8-bit intensity (0-255)",
      applicability: applicability["channel_statistics"]!.status,
      applicabilityReason: applicability["channel_statistics"]!.reason,
      limitations: ["Color balance and contrast reflect scene content or grading, not authorship."],
      provenance: "directly_measured",
    },
    {
      name: "alpha_transparency_ratio",
      version: METRIC_ENGINE_VERSION,
      method: "Fraction of pixels with alpha < 255 in decoded 4-channel raster",
      inputRepresentation: inputDesc,
      preprocessing: input.preprocessing,
      computedAt,
      value: input.declaredAlpha ? channelStats.transparentPixelRatio : 0,
      unit: "ratio (0-1)",
      applicability: "applicable",
      applicabilityReason: "Directly checks whether an alpha channel carries non-opaque pixels.",
      limitations: ["JPEG files do not support alpha transparency."],
      thresholds: { meaningfulTransparencyMinRatio: 0.005 },
      provenance: "directly_measured",
    },
    {
      name: "laplacian_spatial_variance",
      version: METRIC_ENGINE_VERSION,
      method: "Unclamped discrete 3x3 4-neighbor Laplacian kernel variance on interior luminance",
      inputRepresentation: inputDesc,
      preprocessing: input.preprocessing,
      computedAt,
      value: laplacian?.variance ?? null,
      unit: "intensity^2",
      applicability: applicability["laplacian_spatial_variance"]!.status,
      applicabilityReason: applicability["laplacian_spatial_variance"]!.reason,
      limitations: [
        "Measures spatial high-frequency detail and edge contrast energy only.",
        "Does not separate camera sensor noise from sharpness, compression ringing, or digital strokes.",
      ],
      provenance: laplacian ? "derived" : "unavailable",
    },
    {
      name: "sobel_edge_density",
      version: METRIC_ENGINE_VERSION,
      method:
        "3x3 Sobel gradient magnitude fraction above threshold (40/255) and axis-aligned ratio",
      inputRepresentation: inputDesc,
      preprocessing: input.preprocessing,
      computedAt,
      value: edges?.edgeDensity ?? null,
      unit: "ratio (0-1)",
      applicability: applicability["edge_and_boundary_metrics"]!.status,
      applicabilityReason: applicability["edge_and_boundary_metrics"]!.reason,
      limitations: ["Dependent on analysis grid scale and edge gradient threshold."],
      thresholds: { sobelGradientThreshold: 40 },
      provenance: edges ? "derived" : "unavailable",
    },
    {
      name: "flat_block_ratio",
      version: METRIC_ENGINE_VERSION,
      method: "Fraction of 16x16 luminance blocks with population stdev < 2.5",
      inputRepresentation: inputDesc,
      preprocessing: input.preprocessing,
      computedAt,
      value: flatBlockRatio,
      unit: "ratio (0-1)",
      applicability: "applicable",
      applicabilityReason: "Structural uniformity metric used for modality classification.",
      limitations: [
        "Shallow-depth-of-field out-of-focus backgrounds can increase flat block counts.",
      ],
      thresholds: { blockSize: 16, flatStdevThreshold: 2.5 },
      provenance: "derived",
    },
    {
      name: "local_anomaly_detection",
      version: METRIC_ENGINE_VERSION,
      method: anomalyDetection.method,
      inputRepresentation: inputDesc,
      preprocessing: input.preprocessing,
      computedAt,
      value: anomalyDetection.status === "completed" ? anomalyDetection.anomalyCount : null,
      unit: "anomaly blocks",
      applicability: applicability["local_anomaly_detection"]!.status,
      applicabilityReason: applicability["local_anomaly_detection"]!.reason,
      limitations: anomalyDetection.limitations,
      thresholds: { modifiedZScore: ANOMALY_Z_THRESHOLD },
      provenance: anomalyDetection.status === "completed" ? "derived" : "unavailable",
    },
    {
      name: "frequency_domain_2d_fft",
      version: METRIC_ENGINE_VERSION,
      method: spectralMetrics.method,
      inputRepresentation: inputDesc,
      preprocessing: input.preprocessing,
      computedAt,
      value:
        spectralMetrics.status === "measured"
          ? `hf=${spectralMetrics.highFreqEnergyRatio}, rolloff=${spectralMetrics.spectralRollOff}, peak=${spectralMetrics.azimuthalPeakRatio}`
          : null,
      unit: "normalized radial energy ratio",
      applicability: applicability["frequency_domain_2d_fft"]!.status,
      applicabilityReason: applicability["frequency_domain_2d_fft"]!.reason,
      limitations: [
        "Resampled 64x64 patch misses sub-nyquist aliasing patterns present only at native full resolution.",
        "Lossy JPEG compression attenuates high-frequency rings strongly.",
      ],
      provenance: spectralMetrics.status === "measured" ? "derived" : "unavailable",
    },
    {
      name: "noise_residual_srm",
      version: METRIC_ENGINE_VERSION,
      method: noiseResidualMetrics.method,
      inputRepresentation: inputDesc,
      preprocessing: input.preprocessing,
      computedAt,
      value:
        noiseResidualMetrics.status === "measured"
          ? `var=${noiseResidualMetrics.residualVariance}, kurt=${noiseResidualMetrics.residualKurtosis}`
          : null,
      unit: "intensity^2 / excess kurtosis",
      applicability: applicability["noise_residual_srm"]!.status,
      applicabilityReason: applicability["noise_residual_srm"]!.reason,
      limitations: [
        "2nd-order high-pass filter responds to sharp texture edges as well as noise; cannot prove camera PRNU.",
      ],
      provenance: noiseResidualMetrics.status === "measured" ? "derived" : "unavailable",
    },
    {
      name: "sensor_prnu_fingerprint",
      version: METRIC_ENGINE_VERSION,
      method: "Photo Response Non-Uniformity (PRNU) sensor noise extraction",
      inputRepresentation: "Not executed",
      preprocessing: "None",
      computedAt,
      value: null,
      applicability: "not_measured",
      applicabilityReason: applicability["sensor_prnu_fingerprint"]!.reason,
      limitations: ["Requires reference sensor frames from the candidate camera."],
      provenance: "unavailable",
    },
  ];

  return {
    r: channelStats.r,
    g: channelStats.g,
    b: channelStats.b,
    luminanceEntropy: channelStats.luminanceEntropy,
    dynamicRange,
    clippedBlackRatio,
    clippedWhiteRatio,
    hasMeaningfulTransparency: channelStats.hasMeaningfulTransparency,
    transparentPixelRatio: channelStats.transparentPixelRatio,
    laplacianVariance: laplacian?.variance ?? null,
    laplacianStdDev: laplacian?.stdDev ?? null,
    laplacianMeanAbsEnergy: laplacian?.meanAbsEnergy ?? null,
    edgeDensity: edges?.edgeDensity ?? null,
    axisAlignedEdgeRatio: edges?.axisAlignedEdgeRatio ?? null,
    flatBlockRatio,
    quantizedColorCount: channelStats.quantizedColorCount,
    highLuminanceRatio: channelStats.highLuminanceRatio,
    nearBinaryRatio: channelStats.nearBinaryRatio,
    modality,
    applicability,
    anomalyDetection,
    spectralMetrics,
    noiseResidualMetrics,
    provenanceRecords,
  };
}

export function buildUncalibratedScoreSemantics(): ScoreSemantics {
  return {
    kind: "uncalibrated_heuristic_index",
    calibrationStatus: "uncalibrated",
    calibrationDatasetSize: 0,
    range: [0, 100],
    humanProbabilitySupported: false,
    explanation:
      "This index (0-100) aggregates correlation-dampened qualitative visual cues around a neutral 50 baseline. It is an uncalibrated heuristic indicator, not a statistically calibrated probability of AI or human authorship.",
    calibrationHookReady: true,
  };
}

export function buildEvidenceTaxonomy(params: {
  fileProperties: ImageFileProperties;
  modality?: ContentModalityAssessment | undefined;
  applicability?: Record<string, MetricApplicabilityEntry> | undefined;
  measuredMetrics?: MetricProvenanceRecord[] | undefined;
  anomalyDetection?: AnomalyDetectionReport | undefined;
  evidenceSignals: Array<{
    category: string;
    signal: string;
    assessment: string;
    strength: string;
    applicability?: MetricApplicabilityStatus | undefined;
    applicabilityReason?: string | undefined;
    explanation: string;
  }>;
}): EvidenceTaxonomy {
  const fp = params.fileProperties;
  const directlyMeasuredCharacteristics: string[] = [
    `Container format: ${fp.format} (${fp.mimeType}), ${fp.width}x${fp.height} px (${fp.megapixels} MP, ${fp.aspectRatio}), ${(fp.fileSize / 1024).toFixed(1)} KB`,
    `Color & channel structure: ${fp.channels ?? 3} channels, ${fp.depth ?? "8-bit"}, profile=${fp.colorProfile ?? fp.colorSpace ?? "untagged"}, meaningfulTransparency=${fp.hasMeaningfulTransparency ? "yes" : "no"}`,
    ...(fp.sha256Hash ? [`SHA-256 integrity digest: ${fp.sha256Hash.slice(0, 16)}...`] : []),
  ];

  for (const m of params.measuredMetrics ?? []) {
    if ((m.provenance === "directly_measured" || m.provenance === "derived") && m.value !== null) {
      directlyMeasuredCharacteristics.push(
        `${m.name}: ${m.value}${m.unit ? ` ${m.unit}` : ""} (${m.provenance})`,
      );
    }
  }

  const interpretativeObservations: string[] = [];
  const potentialForensicIndicators: string[] = [];
  const contextualObservations: string[] = [];
  const unavailableOrUnverifiedEvidence: string[] = [];

  if (params.modality) {
    contextualObservations.push(
      `Classified content modality: ${params.modality.detectedClass} (confidence: ${params.modality.confidence}) — ${params.modality.rationale}`,
    );
  }
  contextualObservations.push(
    fp.hasExif
      ? "Embedded EXIF header present (note: metadata can be edited or stripped and does not prove capture origin)."
      : "No embedded EXIF header present (common after social media re-encoding or graphic export; not evidence of AI generation).",
  );

  for (const sig of params.evidenceSignals) {
    if (sig.applicability === "not_applicable" || sig.applicability === "not_measured") {
      unavailableOrUnverifiedEvidence.push(
        `${sig.signal} [${sig.category}]: excluded (${sig.applicability}) — ${sig.applicabilityReason ?? "not applicable to detected modality"}`,
      );
      continue;
    }

    if (sig.assessment === "inconclusive") {
      interpretativeObservations.push(`${sig.signal}: ${sig.explanation}`);
    } else if (
      sig.category === "provenance_metadata" ||
      (sig.category === "typography" && sig.assessment === "supporting_human")
    ) {
      contextualObservations.push(`${sig.signal}: ${sig.explanation}`);
    } else if (sig.strength === "high" || sig.strength === "medium") {
      potentialForensicIndicators.push(
        `[${sig.assessment} · ${sig.strength}] ${sig.signal}: ${sig.explanation}`,
      );
    } else {
      interpretativeObservations.push(`${sig.signal}: ${sig.explanation}`);
    }
  }

  if (params.anomalyDetection) {
    if (params.anomalyDetection.status === "completed") {
      if (params.anomalyDetection.anomalyCount > 0) {
        potentialForensicIndicators.push(
          `Computational spatial block check detected ${params.anomalyDetection.anomalyCount} local deviation(s) above z=${params.anomalyDetection.thresholdUsed}.`,
        );
      } else {
        interpretativeObservations.push(
          `Computational spatial block check evaluated ${params.anomalyDetection.totalBlocksEvaluated} grid cells with 0 deviations exceeding z=${params.anomalyDetection.thresholdUsed}.`,
        );
      }
    } else {
      unavailableOrUnverifiedEvidence.push(
        `Local computational anomaly detection: ${params.anomalyDetection.status} — ${params.anomalyDetection.reason ?? "unavailable"}`,
      );
    }
  }

  for (const entry of Object.values(params.applicability ?? {})) {
    if (
      entry.status === "not_measured" ||
      entry.status === "not_applicable" ||
      entry.status === "insufficient_data"
    ) {
      unavailableOrUnverifiedEvidence.push(`${entry.metric} (${entry.status}): ${entry.reason}`);
    }
  }

  return {
    directlyMeasuredCharacteristics,
    interpretativeObservations,
    potentialForensicIndicators,
    contextualObservations,
    unavailableOrUnverifiedEvidence,
  };
}
