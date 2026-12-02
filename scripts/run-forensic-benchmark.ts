import fs from "node:fs";
import path from "node:path";
import type { ImageTransformation } from "../src/lib/benchmark-dataset";
import {
  compareExperiments,
  runForensicExperiment,
  type ExperimentRunArtifact,
} from "../src/lib/forensic-experiment";

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return undefined;
  return process.argv[idx + 1];
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

async function main() {
  const manifestPath = path.resolve(
    process.cwd(),
    parseArg("--manifest") ?? "test/fixtures/benchmark-manifest.json",
  );
  const outputPath = path.resolve(
    process.cwd(),
    parseArg("--out") ?? "src/lib/benchmark-snapshot.json",
  );
  const comparePath = parseArg("--compare-with");
  const includeTransforms = hasFlag("--include-transforms");

  const transforms: ImageTransformation[] = includeTransforms
    ? ["none", "jpeg_q75", "jpeg_q50", "resize_50pct", "crop_center"]
    : ["none"];

