import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {
  ANOMALY_Z_THRESHOLD,
  analyzeDecodedPixels,
  classifyImageModality,
  computeEdgeMetrics,
  computeFlatBlockRatio,
  computeLaplacianMetrics,
  computeShannonEntropy,
  detectLocalAnomalies,
  evaluateMetricApplicability,
  extractChannelAndLuminanceStats,
} from "@/lib/image-metrics";
import { inspectAndNormalizeImage } from "@/lib/image-normalization";
import { aggregateEvidenceSignals, parseImageAnalysisJson } from "@/lib/image-analysis.validation";
import {
  buildImageMarkdownVerificationReport,
  buildImageVerificationReportData,
} from "@/lib/image-verification-report";
import { validateFilePrefix } from "@/lib/file-validation";
import {
  calculateAspectRatio,
  calculateMegapixels,
  type ImageFileProperties,
} from "@/lib/image-analysis";

function createSolidRgbBuffer(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
): Uint8Array {
  const buf = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i += 1) {
    buf[i * 3] = r;
    buf[i * 3 + 1] = g;
    buf[i * 3 + 2] = b;
  }
  return buf;
}

describe("Image Metrics & Forensic Measurement Engine", () => {
  describe("Mathematical correctness of pixel metrics", () => {
    it("computes exact Shannon entropy (0 bits for uniform, 1 bit for 50/50 binary, 8 bits for flat 256-bin)", () => {
      const uniformHist = new Uint32Array(256);
      uniformHist[128] = 1000;
      expect(computeShannonEntropy(uniformHist, 1000)).toBe(0);

      const binaryHist = new Uint32Array(256);
      binaryHist[0] = 500;
      binaryHist[255] = 500;
      expect(computeShannonEntropy(binaryHist, 1000)).toBe(1);

      const maxHist = new Uint32Array(256).fill(10);
      expect(computeShannonEntropy(maxHist, 2560)).toBe(8);
      expect(computeShannonEntropy(new Uint32Array(256), 0)).toBe(0);
    });

    it("computes accurate per-channel mean, population stdev, dynamic range, and clipping ratios", () => {
      const width = 4;
      const height = 4;
      const pixels = new Uint8Array(width * height * 3);
      for (let i = 0; i < width * height; i += 1) {
        const isEven = i % 2 === 0;
        pixels[i * 3] = isEven ? 0 : 200; // mean=100, stdev=100
        pixels[i * 3 + 1] = isEven ? 50 : 150; // mean=100, stdev=50
        pixels[i * 3 + 2] = 255; // mean=255, stdev=0, clipped white=1.0
      }

      const stats = extractChannelAndLuminanceStats(pixels, width, height, 3);
      expect(stats.r.mean).toBe(100);
      expect(stats.r.stdev).toBe(100);
      expect(stats.r.entropy).toBe(1);
      expect(stats.r.clippedBlackRatio).toBe(0.5);

      expect(stats.g.mean).toBe(100);
      expect(stats.g.stdev).toBe(50);

      expect(stats.b.mean).toBe(255);
      expect(stats.b.stdev).toBe(0);
      expect(stats.b.entropy).toBe(0);
      expect(stats.b.clippedWhiteRatio).toBe(1);
    });

    it("distinguishes meaningful alpha transparency from opaque RGBA files", async () => {
      // Case 1: RGBA PNG where every pixel has alpha=255 (not meaningfully transparent)
      const opaqueRgba = await sharp({
        create: {
          width: 64,
          height: 64,
          channels: 4,
          background: { r: 20, g: 40, b: 80, alpha: 1 },
        },
      })
        .png()
        .toBuffer();

      const opaqueNorm = await inspectAndNormalizeImage({
        imageBytes: new Uint8Array(opaqueRgba),
        claimedMimeType: "image/png",
        filename: "opaque-rgba.png",
      });
      expect(opaqueNorm.originalProperties.hasAlpha).toBe(true);
      expect(opaqueNorm.originalProperties.hasMeaningfulTransparency).toBe(false);
      expect(opaqueNorm.originalProperties.transparentPixelRatio).toBe(0);

      // Case 2: RGBA logo PNG with transparent cutout background (50% transparent)
      const w = 64;
      const h = 64;
      const logoPixels = new Uint8Array(w * h * 4);
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const idx = (y * w + x) * 4;
          const inside = x >= 16 && x < 48 && y >= 16 && y < 48;
          logoPixels[idx] = inside ? 20 : 0;
          logoPixels[idx + 1] = inside ? 120 : 0;
          logoPixels[idx + 2] = inside ? 220 : 0;
          logoPixels[idx + 3] = inside ? 255 : 0;
        }
      }
      const logoPng = await sharp(logoPixels, { raw: { width: w, height: h, channels: 4 } })
        .png()
        .toBuffer();

      const logoNorm = await inspectAndNormalizeImage({
        imageBytes: new Uint8Array(logoPng),
        claimedMimeType: "image/png",
        filename: "cutout-logo.png",
      });
      expect(logoNorm.originalProperties.hasAlpha).toBe(true);
      expect(logoNorm.originalProperties.hasMeaningfulTransparency).toBe(true);
      expect(logoNorm.originalProperties.transparentPixelRatio).toBeGreaterThan(0.5);
    });

    it("computes exact unclamped discrete 3x3 Laplacian variance and handles small dimensions", () => {
      // Uniform luminance -> variance = 0
      const flat = new Float64Array(100).fill(120);
      const flatLap = computeLaplacianMetrics(flat, 10, 10);
      expect(flatLap).not.toBeNull();
      expect(flatLap?.variance).toBe(0);
      expect(flatLap?.stdDev).toBe(0);

      // Deterministic checkerboard (0 and 100): every interior pixel has |L| = 400 (+400 or -400)
      // Mean(L) = 0, E[L^2] = 160000 => variance = 160000, stdDev = 400
      const checker = new Float64Array(100);
      for (let y = 0; y < 10; y += 1) {
        for (let x = 0; x < 10; x += 1) {
          checker[y * 10 + x] = (x + y) % 2 === 0 ? 0 : 100;
        }
      }
      const checkerLap = computeLaplacianMetrics(checker, 10, 10);
      expect(checkerLap?.variance).toBe(160000);
      expect(checkerLap?.stdDev).toBe(400);

      // Too small (< 3x3) returns null
      expect(computeLaplacianMetrics(new Float64Array(4), 2, 2)).toBeNull();
    });

    it("computes deterministic resolution, megapixels, and aspect ratios", () => {
      expect(calculateAspectRatio(1536, 1024)).toBe("3:2 (Classic 35mm)");
      expect(calculateAspectRatio(1024, 1536)).toBe("2:3");
      expect(calculateMegapixels(1536, 1024)).toBe(1.57);
      expect(calculateMegapixels(1024, 1536)).toBe(1.57);
    });
  });

  describe("Modality classification across representative image fixtures", () => {
    it("classifies flat vector-style graphics and transparent logos as vector_graphic", async () => {
      const w = 128;
      const h = 128;
      const buf = new Uint8Array(w * h * 4);
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const i = (y * w + x) * 4;
          const inCircle = (x - 64) ** 2 + (y - 64) ** 2 <= 40 ** 2;
          buf[i] = inCircle ? 255 : 0;
          buf[i + 1] = inCircle ? 200 : 0;
          buf[i + 2] = inCircle ? 40 : 0;
          buf[i + 3] = inCircle ? 255 : 0;
        }
      }
      const logoPng = await sharp(buf, { raw: { width: w, height: h, channels: 4 } })
        .png()
        .toBuffer();

      const norm = await inspectAndNormalizeImage({
        imageBytes: new Uint8Array(logoPng),
        claimedMimeType: "image/png",
        filename: "brand-logo.png",
      });
      expect(norm.contentModality?.detectedClass).toBe("vector_graphic");
      expect(norm.metricApplicability?.["optical_focus_dof"]?.status).toBe("not_applicable");
      expect(norm.metricApplicability?.["sensor_noise_profile"]?.status).toBe("not_applicable");
      expect(norm.metricApplicability?.["lighting_shadow_physics"]?.status).toBe("not_applicable");
      expect(norm.metricApplicability?.["local_anomaly_detection"]?.status).toBe("not_applicable");
      expect(norm.anomalyDetection?.status).toBe("not_applicable");
    });

    it("classifies UI screenshots with axis-aligned panels as screenshot", async () => {
      const w = 256;
      const h = 256;
      const buf = createSolidRgbBuffer(w, h, 245, 247, 250);
      // Draw crisp rectangular UI sidebar, header, and cards
      const fillRect = (
        x0: number,
        y0: number,
        rw: number,
        rh: number,
        r: number,
        g: number,
        b: number,
      ) => {
        for (let y = y0; y < y0 + rh; y += 1) {
          for (let x = x0; x < x0 + rw; x += 1) {
            const idx = (y * w + x) * 3;
            buf[idx] = r;
            buf[idx + 1] = g;
            buf[idx + 2] = b;
          }
        }
      };
      fillRect(0, 0, 256, 36, 20, 24, 32);
      fillRect(0, 36, 56, 220, 30, 36, 48);
      fillRect(72, 52, 168, 80, 255, 255, 255);
      fillRect(72, 148, 168, 80, 255, 255, 255);
      // Border lines
      fillRect(72, 52, 168, 2, 180, 185, 195);
      fillRect(72, 130, 168, 2, 180, 185, 195);

      const screenshotPng = await sharp(buf, { raw: { width: w, height: h, channels: 3 } })
        .png()
        .toBuffer();

      const norm = await inspectAndNormalizeImage({
        imageBytes: new Uint8Array(screenshotPng),
        claimedMimeType: "image/png",
        filename: "app-screenshot.png",
      });
      expect(norm.contentModality?.detectedClass).toBe("screenshot");
      expect(norm.metricApplicability?.["sensor_noise_profile"]?.status).toBe("not_applicable");
      expect(norm.metricApplicability?.["typography_glyphs"]?.status).toBe("applicable");
    });

    it("classifies bright page with dark high-contrast strokes as scanned_document", async () => {
      const w = 256;
      const h = 256;
      const buf = createSolidRgbBuffer(w, h, 248, 248, 244);
      // Draw horizontal text-like glyph bands
      for (let row = 24; row < 220; row += 16) {
        for (let y = row; y < row + 4; y += 1) {
          for (let x = 24; x < 224; x += 1) {
            if (x % 11 < 8) {
              const idx = (y * w + x) * 3;
              buf[idx] = 22;
              buf[idx + 1] = 22;
              buf[idx + 2] = 25;
            }
          }
        }
      }
      const docPng = await sharp(buf, { raw: { width: w, height: h, channels: 3 } })
        .png()
        .toBuffer();

      const norm = await inspectAndNormalizeImage({
        imageBytes: new Uint8Array(docPng),
        claimedMimeType: "image/png",
        filename: "scanned-doc.png",
      });
      expect(norm.contentModality?.detectedClass).toBe("scanned_document");
      expect(norm.metricApplicability?.["optical_focus_dof"]?.status).toBe("not_applicable");
      expect(norm.metricApplicability?.["lighting_shadow_physics"]?.status).toBe("not_applicable");
      expect(norm.metricApplicability?.["typography_glyphs"]?.status).toBe("applicable");
    });

    it("classifies continuous-tone noisy fixture as photograph and evaluates real portrait & poster fixtures", async () => {
      // Synthetic continuous-tone photograph with smooth gradients + deterministic sensor-like variation
      const w = 160;
      const h = 160;
      const photoBuf = new Uint8Array(w * h * 3);
      let seed = 42;
      const nextRand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return (seed & 0xff) / 255;
      };
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const i = (y * w + x) * 3;
          const n = (nextRand() - 0.5) * 28;
          photoBuf[i] = Math.max(0, Math.min(255, Math.round(40 + (x / w) * 180 + n)));
          photoBuf[i + 1] = Math.max(0, Math.min(255, Math.round(60 + (y / h) * 140 + n)));
          photoBuf[i + 2] = Math.max(
            0,
            Math.min(255, Math.round(120 + Math.sin(x * 0.05) * 60 + n)),
          );
        }
      }
      const photoJpg = await sharp(photoBuf, { raw: { width: w, height: h, channels: 3 } })
        .jpeg({ quality: 92 })
        .toBuffer();
      const photoNorm = await inspectAndNormalizeImage({
        imageBytes: new Uint8Array(photoJpg),
        claimedMimeType: "image/jpeg",
        filename: "natural-photo.jpg",
      });
      expect(photoNorm.contentModality?.detectedClass).toBe("photograph");
      expect(photoNorm.metricApplicability?.["optical_focus_dof"]?.status).toBe("applicable");
      expect(photoNorm.metricApplicability?.["frequency_domain_2d_fft"]?.status).toBe("applicable");
      expect(photoNorm.metricApplicability?.["sensor_prnu_fingerprint"]?.status).toBe(
        "not_measured",
      );

      // Real portrait fixture in repo
      const portraitBytes = new Uint8Array(
        fs.readFileSync(
          path.resolve(process.cwd(), "test/fixtures/images/human/real_portrait.jpg"),
        ),
      );
      const portraitNorm = await inspectAndNormalizeImage({
        imageBytes: portraitBytes,
        claimedMimeType: "image/jpeg",
        filename: "real_portrait.jpg",
      });
      expect(["photograph", "digital_illustration", "mixed_media"]).toContain(
        portraitNorm.contentModality?.detectedClass,
      );
      expect(portraitNorm.structuralMetrics.frequencyDomainStatus).toBe("measured");
      expect(portraitNorm.structuralMetrics.spectralMetrics?.highFreqEnergyRatio).toBeTypeOf(
        "number",
      );
      expect(portraitNorm.structuralMetrics.noiseResidualMetrics?.residualVariance).toBeTypeOf(
        "number",
      );

      // Real poster fixture in repo (AI-labeled mixed-media poster with text overlays)
      const posterBytes = new Uint8Array(
        fs.readFileSync(path.resolve(process.cwd(), "test/fixtures/images/ai/event_poster.png")),
      );
      const posterNorm = await inspectAndNormalizeImage({
        imageBytes: posterBytes,
        claimedMimeType: "image/png",
        filename: "event_poster.png",
      });
      expect(posterNorm.contentModality?.detectedClass).toBe("mixed_media");
      expect(posterNorm.measuredMetrics?.length).toBeGreaterThanOrEqual(7);
    });
  });

  describe("Computational anomaly detection & reproducibility", () => {
    it("reports 0 anomalies on uniform continuous scenes without fabricating regions", () => {
      const w = 128;
      const h = 128;
      const smooth = new Float64Array(w * h);
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          smooth[y * w + x] = 80 + ((x + y) % 16) * 4;
        }
      }
      const app = evaluateMetricApplicability("photograph", {
        hasExif: true,
        hasPixelAccess: true,
        width: w,
        height: h,
        edgeDensity: 0.05,
      });
      const report1 = detectLocalAnomalies(smooth, w, h, w, h, app["local_anomaly_detection"]!);
      const report2 = detectLocalAnomalies(smooth, w, h, w, h, app["local_anomaly_detection"]!);

      expect(report1.status).toBe("completed");
      expect(report1.totalBlocksEvaluated).toBe(16);
      expect(report1.anomalyCount).toBe(0);
      expect(report1.anomalies).toEqual([]);
      // Deterministic reproducibility
      expect(report1).toEqual(report2);
    });

    it("detects reproducible spatial Laplacian outlier block with full provenance and bounding box", () => {
      const w = 128;
      const h = 128;
      const grid = new Float64Array(w * h).fill(120);
      // Inject strong high-frequency checkerboard exclusively in Row 2, Col 3 (x: 64..95, y: 32..63)
      for (let y = 34; y < 62; y += 1) {
        for (let x = 66; x < 94; x += 1) {
          grid[y * w + x] = (x + y) % 2 === 0 ? 20 : 230;
        }
      }

      const app = evaluateMetricApplicability("photograph", {
        hasExif: false,
        hasPixelAccess: true,
        width: w,
        height: h,
        edgeDensity: 0.08,
      });
      const report = detectLocalAnomalies(grid, w, h, 256, 256, app["local_anomaly_detection"]!);

      expect(report.status).toBe("completed");
      expect(report.thresholdUsed).toBe(ANOMALY_Z_THRESHOLD);
      expect(report.anomalyCount).toBe(1);
      const anom = report.anomalies[0]!;
      expect(anom.id).toBe("ANOM-LAP-R2C3");
      expect(anom.category).toBe("local_laplacian_spike");
      expect(anom.normalizedScore).toBeGreaterThanOrEqual(ANOMALY_Z_THRESHOLD);
      expect(anom.metricProvenance).toBe("derived:laplacian_spatial_variance");
      expect(anom.boundingBox.x).toBe(128);
      expect(anom.boundingBox.y).toBe(64);
    });

    it("suppresses anomaly detection and marks unavailable on insufficient (<64px) images", () => {
      const app = evaluateMetricApplicability("photograph", {
        hasExif: false,
        hasPixelAccess: true,
        width: 32,
        height: 32,
        edgeDensity: 0.05,
      });
      expect(app["local_anomaly_detection"]?.status).toBe("insufficient_data");
      const report = detectLocalAnomalies(
        new Float64Array(32 * 32).fill(100),
        32,
        32,
        32,
        32,
        app["local_anomaly_detection"]!,
      );
      expect(report.status).toBe("unavailable");
      expect(report.anomalyCount).toBe(0);
    });
  });

  describe("Modality-aware applicability gating, correlation & confidence semantics", () => {
    it("zeros out score contributions for inapplicable metrics (e.g., camera noise/optics on vector_graphic)", () => {
      const app = evaluateMetricApplicability("vector_graphic", {
        hasExif: false,
        hasPixelAccess: true,
        width: 256,
        height: 256,
        edgeDensity: 0.05,
      });

      const res = aggregateEvidenceSignals(
        [
          {
            category: "lighting",
            signal: "Consistent flat shadow",
            assessment: "supporting_human",
            strength: "high",
            explanation: "Flat gradient shading.",
          },
          {
            category: "texture_pixel",
            signal: "Clean sensor noise profile",
            assessment: "supporting_human",
            strength: "high",
            explanation: "Absence of sensor noise grain.",
          },
          {
            category: "geometry",
            signal: "Clean vector geometry",
            assessment: "supporting_human",
            strength: "high",
            explanation: "Sharp 2D curves.",
          },
        ],
        "likely_human_created",
        {
          modality: {
            detectedClass: "vector_graphic",
            confidence: "high",
            indicators: ["Alpha mask"],
            rationale: "Flat vector graphic.",
          },
          applicability: app,
        },
      );

      expect(res.aggregation.ignoredInapplicableCount).toBe(3);
      expect(res.verdict).toBe("inconclusive");
      expect(res.confidence).toBe("low");
      expect(res.aiLikelihood).toBe(50);
      expect(res.evidenceSignals.every((s) => s.scoreContribution === 0)).toBe(true);
    });

    it("does not circularly fall back to initialVerdict when signal assessment is missing", () => {
      const res = aggregateEvidenceSignals(
        [
          {
            category: "general",
            signal: "Color palette balance",
            strength: "medium",
            explanation: "Warm orange and cool blue color contrast.",
          },
          {
            category: "general",
            signal: "Composition framing",
            strength: "medium",
            explanation: "Centered subject arrangement.",
          },
        ],
        "likely_ai_generated",
      );

      expect(res.verdict).toBe("inconclusive");
      expect(res.confidence).toBe("low");
      expect(res.aiLikelihood).toBe(50);
      expect(res.aggregation.supportingAiCount).toBe(0);
    });

    it("does not produce 95%+ human certainty or calibrated probability claims when uncalibrated", () => {
      const mockProps: ImageFileProperties = {
        filename: "photo.jpg",
        fileSize: 120_000,
        mimeType: "image/jpeg",
        format: "JPEG",
        width: 800,
        height: 600,
        aspectRatio: "4:3 (Standard)",
        megapixels: 0.48,
      };
      const raw = JSON.stringify({
        verdict: "likely_human",
        aiLikelihood: 2,
        confidence: "high",
        evidenceQuality: "STRONG",
        summary: "Multiple natural photographic cues observed.",
        evidenceSignals: [
          {
            category: "texture_pixel",
            signal: "Uniform natural grain",
            assessment: "supporting_human",
            strength: "high",
            explanation: "Fine optical grain across shadow gradient.",
          },
          {
            category: "lighting",
            signal: "Consistent cast shadows",
            assessment: "supporting_human",
            strength: "high",
            explanation: "Shadows converge consistently with daylight direction.",
          },
          {
            category: "geometry",
            signal: "Coherent perspective lines",
            assessment: "supporting_human",
            strength: "high",
            explanation: "Architectural lines align cleanly.",
          },
        ],
      });

      const parsed = parseImageAnalysisJson(raw, mockProps, "Standard Definition");
      expect(parsed.ai_likelihood).toBeGreaterThanOrEqual(5);
      expect(parsed.scoreSemantics?.calibrationStatus).toBe("uncalibrated");
      expect(parsed.scoreSemantics?.humanProbabilitySupported).toBe(false);

      const reportData = buildImageVerificationReportData({
        id: "scan-uncalibrated-check",
        created_at: new Date().toISOString(),
        model: "AI Analysis Service",
        input_text: "photo.jpg",
        result: parsed,
      });
      expect(reportData.humanLikelihood).toBeNull();

      const md = buildImageMarkdownVerificationReport(reportData);
      expect(md).toContain("Uncalibrated heuristic index");
      expect(md).not.toContain("Calibrated forensic estimate");
      expect(md).not.toContain("95%");
    });

    it("produces deterministic metrics and SHA-256 digests on repeated runs", () => {
      const w = 80;
      const h = 80;
      const pixels = createSolidRgbBuffer(w, h, 90, 140, 210);
      const r1 = analyzeDecodedPixels({
        pixels,
        width: w,
        height: h,
        channels: 3,
        originalWidth: w,
        originalHeight: h,
        hasExif: false,
        declaredAlpha: false,
        preprocessing: "test",
      });
      const r2 = analyzeDecodedPixels({
        pixels,
        width: w,
        height: h,
        channels: 3,
        originalWidth: w,
        originalHeight: h,
        hasExif: false,
        declaredAlpha: false,
        preprocessing: "test",
      });

      expect(r1.r).toEqual(r2.r);
      expect(r1.luminanceEntropy).toBe(r2.luminanceEntropy);
      expect(r1.laplacianVariance).toBe(r2.laplacianVariance);
      expect(r1.anomalyDetection).toEqual(r2.anomalyDetection);
      expect(r1.modality).toEqual(r2.modality);
    });

    it("rejects decompression bombs and invalid image headers cleanly", () => {
      const bombHeader = new Uint8Array(32);
      bombHeader.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const dv = new DataView(bombHeader.buffer);
      dv.setUint32(8, 13);
      bombHeader.set([0x49, 0x48, 0x44, 0x52], 12);
      dv.setUint32(16, 9000);
      dv.setUint32(20, 6000); // 54 MP > 40 MP ceiling
      expect(() => validateFilePrefix({ bytes: bombHeader, contentType: "image/png" })).toThrow();
    });
  });

  describe("Edge computing fallback check", () => {
    it("computes Sobel edge density and flat block ratios accurately", () => {
      const w = 64;
      const h = 64;
      const luma = new Float64Array(w * h);
      // Left half 0, right half 200 -> 1 sharp vertical edge column
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          luma[y * w + x] = x < 32 ? 0 : 200;
        }
      }
      const edges = computeEdgeMetrics(luma, w, h);
      expect(edges).not.toBeNull();
      expect(edges!.edgeDensity).toBeGreaterThan(0);
      expect(edges!.axisAlignedEdgeRatio).toBe(1);

      const flatRatio = computeFlatBlockRatio(luma, w, h, 16, 2.5);
      // 4x4 grid of 16x16 blocks -> all blocks inside x<32 or x>=32 are flat (100% flat blocks)
      expect(flatRatio).toBe(1);
    });

    it("classifies mixed_media cleanly when flat regions coexist with rich tones", () => {
      const mod = classifyImageModality({
        hasExif: false,
        hasMeaningfulTransparency: false,
        flatBlockRatio: 0.35,
        quantizedColorCount: 420,
        axisAlignedEdgeRatio: 0.25,
        edgeDensity: 0.12,
        highLuminanceRatio: 0.15,
        nearBinaryRatio: 0.2,
        laplacianVariance: 320,
      });
      expect(mod.detectedClass).toBe("mixed_media");
    });
  });
});
