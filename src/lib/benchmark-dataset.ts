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

