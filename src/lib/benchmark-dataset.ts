import crypto from "node:crypto";
import path from "node:path";
import { z } from "zod";
import { loadSharp } from "./image-normalization";

export const GroundTruthClassSchema = z.enum(["ai", "human", "edited", "unknown"]);
export type GroundTruthClass = z.infer<typeof GroundTruthClassSchema>;

export const DatasetSplitSchema = z.enum(["dev", "validation", "holdout"]);
export type DatasetSplit = z.infer<typeof DatasetSplitSchema>;

export const ImageTransformationSchema = z.enum([
  "none",
  "jpeg_q75",
  "jpeg_q50",
  "resize_50pct",
  "crop_center",
  "blur_sigma_1",
  "reencoded_png",
]);
export type ImageTransformation = z.infer<typeof ImageTransformationSchema>;

export const BenchmarkFormatSchema = z.enum(["PNG", "JPEG", "WEBP"]);
export type BenchmarkFormat = z.infer<typeof BenchmarkFormatSchema>;

const SAFE_REL_PATH_REGEX = /^[a-zA-Z0-9._/-]+$/;

export const BenchmarkDatasetSampleSchema = z
  .object({
    sampleId: z.string().min(2).max(128),
    relativePath: z
      .string()
      .min(3)
      .max(512)
      .refine(
        (p) =>
          !p.startsWith("/") &&
          !p.includes("..") &&
          !p.includes("\\") &&
          SAFE_REL_PATH_REGEX.test(p),
        { message: "relativePath must be a normalized, traversal-free relative workspace path" },
      ),
    sha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/i, "sha256 must be a lowercase 64-character hex digest")
      .optional(),
    source: z.string().min(2).max(200),
    provenance: z.string().min(4).max(500),
    license: z.string().min(2).max(120),
    groundTruthLabel: GroundTruthClassSchema,
    labelVerified: z.boolean(),
    generationMethod: z.string().min(2).max(160),
    expectedModality: z
      .enum([
        "photograph",
        "digital_illustration",
        "vector_graphic",
        "screenshot",
        "scanned_document",
        "mixed_media",
        "unknown",
      ])
      .optional(),
    format: BenchmarkFormatSchema,
    width: z.number().int().min(0).max(32768),
    height: z.number().int().min(0).max(32768),
    transformations: z.array(ImageTransformationSchema).min(1).default(["none"]),
    split: DatasetSplitSchema,
    corruptExpected: z.boolean().optional().default(false),
    notes: z.string().max(600).optional(),
  })
  .superRefine((sample, ctx) => {
    if (sample.groundTruthLabel === "unknown" && sample.labelVerified) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["labelVerified"],
        message: "Samples with groundTruthLabel 'unknown' cannot be marked labelVerified=true.",
      });
    }
    if (!sample.corruptExpected && (sample.width <= 0 || sample.height <= 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["width"],
        message: "Non-corrupt benchmark samples must declare positive width and height.",
      });
    }
  });

export type BenchmarkDatasetSample = z.infer<typeof BenchmarkDatasetSampleSchema>;

export const BenchmarkDatasetManifestSchema = z
  .object({
    datasetId: z.string().min(2).max(100),
    datasetVersion: z.string().min(1).max(40),
    description: z.string().min(4).max(1000),
    license: z.string().min(2).max(160),
    createdAt: z.string().min(8).max(64),
    limitations: z.array(z.string().max(400)).default([]),
    samples: z.array(BenchmarkDatasetSampleSchema).min(1),
  })
  .superRefine((manifest, ctx) => {
    const seen = new Set<string>();
    manifest.samples.forEach((sample, idx) => {
      if (seen.has(sample.sampleId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["samples", idx, "sampleId"],
          message: `Duplicate sampleId '${sample.sampleId}' in benchmark manifest.`,
        });
      }
      seen.add(sample.sampleId);
    });
  });

export type BenchmarkDatasetManifest = z.infer<typeof BenchmarkDatasetManifestSchema>;

export function validateBenchmarkManifest(input: unknown): BenchmarkDatasetManifest {
  return BenchmarkDatasetManifestSchema.parse(input);
}

export function resolveSafeSamplePath(workspaceRoot: string, relativePath: string): string {
  const rootResolved = path.resolve(workspaceRoot);
  const candidate = path.resolve(rootResolved, relativePath);
  if (!candidate.startsWith(rootResolved + path.sep)) {
    throw new Error(`Unsafe benchmark asset path outside workspace root: ${relativePath}`);
  }
  return candidate;
}

export function computeBytesSha256(bytes: Uint8Array): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

export interface SampleIntegrityCheckResult {
  sampleId: string;
  valid: boolean;
  actualSha256: string;
  sha256Matched: boolean;
  reason?: string | undefined;
}

export function verifySampleBytesIntegrity(
  sample: BenchmarkDatasetSample,
  bytes: Uint8Array,
): SampleIntegrityCheckResult {
  const actualSha256 = computeBytesSha256(bytes);
  if (bytes.length === 0) {
    return {
      sampleId: sample.sampleId,
      valid: false,
      actualSha256,
      sha256Matched: false,
      reason: "Asset file is empty (0 bytes).",
    };
  }
  if (sample.sha256 && sample.sha256.toLowerCase() !== actualSha256.toLowerCase()) {
    return {
      sampleId: sample.sampleId,
      valid: false,
      actualSha256,
      sha256Matched: false,
      reason: `SHA-256 mismatch (expected ${sample.sha256.slice(0, 12)}..., got ${actualSha256.slice(0, 12)}...).`,
    };
  }
  return {
    sampleId: sample.sampleId,
    valid: true,
    actualSha256,
    sha256Matched: sample.sha256 ? true : true,
  };
}

/**
 * Applies a deterministic image transformation in memory for robustness evaluation
 * (JPEG compression, downscaling, center cropping, Gaussian smoothing, PNG re-encode).
 */
export async function applyDeterministicTransform(
  imageBytes: Uint8Array,
  transform: ImageTransformation,
): Promise<{ bytes: Uint8Array; mimeType: string; format: BenchmarkFormat }> {
  const sharp = await loadSharp();
  if (!sharp) {
    throw new Error("sharp raster decoder is required to apply benchmark image transformations.");
  }

  const base = sharp(imageBytes, { failOn: "error", limitInputPixels: 40_000_000 }).rotate();
  const meta = await base.metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;

  if (transform === "none") {
    const fmt = (meta.format ?? "").toLowerCase();
    const format: BenchmarkFormat = fmt === "png" ? "PNG" : fmt === "webp" ? "WEBP" : "JPEG";
    const mimeType =
      format === "PNG" ? "image/png" : format === "WEBP" ? "image/webp" : "image/jpeg";
    return { bytes: imageBytes, mimeType, format };
  }

  if (transform === "jpeg_q75" || transform === "jpeg_q50") {
    const quality = transform === "jpeg_q75" ? 75 : 50;
    const out = await base
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({ quality })
      .toBuffer();
    return { bytes: new Uint8Array(out), mimeType: "image/jpeg", format: "JPEG" };
  }

  if (transform === "reencoded_png") {
    const out = await base.png({ compressionLevel: 9 }).toBuffer();
    return { bytes: new Uint8Array(out), mimeType: "image/png", format: "PNG" };
  }

  if (transform === "resize_50pct") {
    const targetW = Math.max(16, Math.round(width * 0.5));
    const targetH = Math.max(16, Math.round(height * 0.5));
    const out = await base.resize(targetW, targetH, { kernel: "lanczos3" }).png().toBuffer();
    return { bytes: new Uint8Array(out), mimeType: "image/png", format: "PNG" };
  }

  if (transform === "crop_center") {
    const cropW = Math.max(16, Math.round(width * 0.6));
    const cropH = Math.max(16, Math.round(height * 0.6));
    const left = Math.max(0, Math.floor((width - cropW) / 2));
    const top = Math.max(0, Math.floor((height - cropH) / 2));
    const out = await base.extract({ left, top, width: cropW, height: cropH }).png().toBuffer();
    return { bytes: new Uint8Array(out), mimeType: "image/png", format: "PNG" };
  }

  if (transform === "blur_sigma_1") {
    const out = await base.blur(1.0).png().toBuffer();
    return { bytes: new Uint8Array(out), mimeType: "image/png", format: "PNG" };
  }

  throw new Error(`Unsupported benchmark transformation: ${String(transform)}`);
}
