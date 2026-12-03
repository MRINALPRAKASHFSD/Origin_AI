/**
 * Hardware-agnostic forensic compute interface.
 * Provides deterministic CPU TypeScript implementations (2D Radix-2 FFT spectral analysis
 * and 3x3 high-pass noise residual extraction) plus an optional remote NVIDIA GPU adapter
 * contract for future CUDA/Triton acceleration (CNN, ViT, large-patch FFT, dense PRNU).
 *
 * GPU hardware (e.g. DGX Spark) is NEVER required at runtime; CPU remains the canonical
 * reference backend.
 */

export type ComputeBackendId = "cpu-ts-v1" | "remote-nvidia-cuda-v1";

export interface ComputeCapabilities {
  frequencyDomain2dDft: boolean;
  noiseResidualSrm: boolean;
  spatialAnomalyDetection: boolean;
  cnnArtifactDetector: boolean;
  vitForensicBackbone: boolean;
}

export interface FrequencySpectrum2dResult {
  status: "measured" | "insufficient_data" | "not_measured";
  method: string;
  patchSize: number;
  highFreqEnergyRatio: number | null;
  spectralRollOff: number | null;
  azimuthalPeakRatio: number | null;
  radialBandEnergies: number[];
  totalAcEnergy: number | null;
  backendId: ComputeBackendId;
}

export interface NoiseResidualResult {
  status: "measured" | "insufficient_data" | "not_measured";
  method: string;
  residualVariance: number | null;
  residualStdDev: number | null;
  residualMeanAbs: number | null;
  residualKurtosis: number | null;
  backendId: ComputeBackendId;
}

export interface RemoteGpuInferenceResponse {
  backendVersion: string;
  deviceName?: string;
  frequencySpectrum?: FrequencySpectrum2dResult;
  noiseResidual?: NoiseResidualResult;
  cnnArtifactScore?: number | null;
  vitBackboneScore?: number | null;
}

export interface ForensicComputeBackend {
  readonly backendId: ComputeBackendId;
  readonly capabilities: ComputeCapabilities;
  computeFrequencySpectrum2d(
    luminance: Float64Array,
    width: number,
    height: number,
  ): FrequencySpectrum2dResult;
  computeNoiseResidual(luminance: Float64Array, width: number, height: number): NoiseResidualResult;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Bilinearly resamples an arbitrary luminance raster onto a square N x N grid (N=64)
 * for translation-consistent, size-normalized 2D frequency analysis.
 */
function resampleSquareBilinear(
  src: Float64Array,
  srcW: number,
  srcH: number,
  targetSize: number,
): Float64Array {
  const out = new Float64Array(targetSize * targetSize);
  if (srcW === targetSize && srcH === targetSize) {
    out.set(src);
    return out;
  }

  const xScale = srcW > 1 ? (srcW - 1) / Math.max(1, targetSize - 1) : 0;
  const yScale = srcH > 1 ? (srcH - 1) / Math.max(1, targetSize - 1) : 0;

  for (let ty = 0; ty < targetSize; ty += 1) {
    const sy = ty * yScale;
    const y0 = Math.floor(sy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const wy = sy - y0;

    for (let tx = 0; tx < targetSize; tx += 1) {
      const sx = tx * xScale;
      const x0 = Math.floor(sx);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const wx = sx - x0;

      const v00 = src[y0 * srcW + x0] ?? 0;
      const v10 = src[y0 * srcW + x1] ?? 0;
      const v01 = src[y1 * srcW + x0] ?? 0;
      const v11 = src[y1 * srcW + x1] ?? 0;

      const top = v00 * (1 - wx) + v10 * wx;
      const bottom = v01 * (1 - wx) + v11 * wx;
      out[ty * targetSize + tx] = top * (1 - wy) + bottom * wy;
    }
  }

  return out;
}

/**
 * In-place 1D complex Radix-2 Cooley-Tukey FFT. Requires N to be a power of 2.
 */
function fft1d(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  let j = 0;
  for (let i = 1; i < n; i += 1) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tmpR = re[i]!;
      const tmpI = im[i]!;
      re[i] = re[j]!;
      im[i] = im[j]!;
      re[j] = tmpR;
      im[j] = tmpI;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angleStep = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k += 1) {
        const theta = angleStep * k;
        const wr = Math.cos(theta);
        const wi = Math.sin(theta);

        const evenIdx = i + k;
        const oddIdx = evenIdx + half;

        const or = re[oddIdx]!;
        const oi = im[oddIdx]!;
        const tr = wr * or - wi * oi;
        const ti = wr * oi + wi * or;

        re[oddIdx] = re[evenIdx]! - tr;
        im[oddIdx] = im[evenIdx]! - ti;
        re[evenIdx] = re[evenIdx]! + tr;
        im[evenIdx] = im[evenIdx]! + ti;
      }
    }
  }
}

/**
 * Computes a deterministic 64x64 Hann-windowed 2D Radix-2 FFT radial power spectrum
 * on ITU-R BT.709 luminance.
 */
export function computeFrequencySpectrum2dCpu(
  luminance: Float64Array,
  width: number,
  height: number,
  patchSize = 64,
): FrequencySpectrum2dResult {
  const method = `2D Radix-2 Cooley-Tukey FFT (${patchSize}x${patchSize}, 2D Hann window, DC-subtracted radial spectrum)`;
  if (width < patchSize || height < patchSize || luminance.length < width * height) {
    return {
      status: "insufficient_data",
      method,
      patchSize,
      highFreqEnergyRatio: null,
      spectralRollOff: null,
      azimuthalPeakRatio: null,
      radialBandEnergies: [],
      totalAcEnergy: null,
      backendId: "cpu-ts-v1",
    };
  }

  const patch = resampleSquareBilinear(luminance, width, height, patchSize);
  const n = patchSize;
  const totalCount = n * n;

  let mean = 0;
  for (let i = 0; i < totalCount; i += 1) {
    mean += patch[i]!;
  }
  mean /= totalCount;

  // Apply separable 2D Hann window after DC subtraction
  const re = new Float64Array(totalCount);
  const im = new Float64Array(totalCount);
  const denom = Math.max(1, n - 1);
  for (let y = 0; y < n; y += 1) {
    const wy = 0.5 * (1 - Math.cos((2 * Math.PI * y) / denom));
    for (let x = 0; x < n; x += 1) {
      const wx = 0.5 * (1 - Math.cos((2 * Math.PI * x) / denom));
      const idx = y * n + x;
      re[idx] = (patch[idx]! - mean) * wx * wy;
    }
  }

  // Row-wise 1D FFT
  const rowRe = new Float64Array(n);
  const rowIm = new Float64Array(n);
  for (let y = 0; y < n; y += 1) {
    const offset = y * n;
    for (let x = 0; x < n; x += 1) {
      rowRe[x] = re[offset + x]!;
      rowIm[x] = im[offset + x]!;
    }
    fft1d(rowRe, rowIm);
    for (let x = 0; x < n; x += 1) {
      re[offset + x] = rowRe[x]!;
      im[offset + x] = rowIm[x]!;
    }
  }

  // Column-wise 1D FFT
  const colRe = new Float64Array(n);
  const colIm = new Float64Array(n);
  for (let x = 0; x < n; x += 1) {
    for (let y = 0; y < n; y += 1) {
      const idx = y * n + x;
      colRe[y] = re[idx]!;
      colIm[y] = im[idx]!;
    }
    fft1d(colRe, colIm);
    for (let y = 0; y < n; y += 1) {
      const idx = y * n + x;
      re[idx] = colRe[y]!;
      im[idx] = colIm[y]!;
    }
  }

  // Bin centered AC frequencies into 8 azimuthal radial rings up to Nyquist radius (n / 2)
  const numBins = 8;
  const binSums = new Float64Array(numBins);
  const binCounts = new Uint32Array(numBins);
  const half = n / 2;
  let totalAcPower = 0;
  let highFreqPower = 0;

  for (let v = 0; v < n; v += 1) {
    const dv = v <= half ? v : v - n;
    for (let u = 0; u < n; u += 1) {
      if (u === 0 && v === 0) continue; // Skip DC bin
      const du = u <= half ? u : u - n;
      const radiusNorm = Math.sqrt(du * du + dv * dv) / half; // [0, sqrt(2)]
      if (radiusNorm > 1.0) continue; // Restrict to isotropic Nyquist disk

      const idx = v * n + u;
      const magSq = (re[idx]! * re[idx]! + im[idx]! * im[idx]!) / totalCount;
      totalAcPower += magSq;
      if (radiusNorm >= 0.5) {
        highFreqPower += magSq;
      }
      const bin = Math.min(numBins - 1, Math.floor(radiusNorm * numBins));
      binSums[bin]! += magSq;
      binCounts[bin]! += 1;
    }
  }

  const radialBandEnergies: number[] = [];
  let sumMeanBand = 0;
  let maxBandMean = 0;
  for (let b = 0; b < numBins; b += 1) {
    const meanBand = binCounts[b]! > 0 ? binSums[b]! / binCounts[b]! : 0;
    const logEnergy = roundTo(Math.log1p(meanBand), 4);
    radialBandEnergies.push(logEnergy);
    sumMeanBand += meanBand;
    if (meanBand > maxBandMean) maxBandMean = meanBand;
  }

  const avgBand = sumMeanBand / numBins;
  const azimuthalPeakRatio = avgBand > 0 ? roundTo(maxBandMean / avgBand, 3) : 0;
  const highFreqEnergyRatio = totalAcPower > 0 ? roundTo(highFreqPower / totalAcPower, 4) : 0;

  // Spectral roll-off (85% cumulative AC power across 8 Nyquist rings)
  let cumulative = 0;
  let rollOff = 1.0;
  for (let b = 0; b < numBins; b += 1) {
    cumulative += binSums[b]!;
    if (totalAcPower > 0 && cumulative / totalAcPower >= 0.85) {
      rollOff = roundTo((b + 1) / numBins, 3);
      break;
    }
  }

  return {
    status: "measured",
    method,
    patchSize,
    highFreqEnergyRatio,
    spectralRollOff: rollOff,
    azimuthalPeakRatio,
    radialBandEnergies,
    totalAcEnergy: roundTo(Math.log1p(totalAcPower), 4),
    backendId: "cpu-ts-v1",
  };
}

/**
 * Computes an SRM-inspired 3x3 2nd-order high-pass spatial noise residual:
 * K = [-1, 2, -1; 2, -4, 2; -1, 2, -1] / 4
 * Measures residual variance and excess kurtosis without claiming camera PRNU origin.
 */
export function computeNoiseResidualCpu(
  luminance: Float64Array,
  width: number,
  height: number,
): NoiseResidualResult {
  const method = "3x3 SRM-style 2nd-order high-pass residual kernel (variance & excess kurtosis)";
  if (width < 8 || height < 8 || luminance.length < width * height) {
    return {
      status: "insufficient_data",
      method,
      residualVariance: null,
      residualStdDev: null,
      residualMeanAbs: null,
      residualKurtosis: null,
      backendId: "cpu-ts-v1",
    };
  }

  const count = (width - 2) * (height - 2);
  const residuals = new Float64Array(count);
  let idxOut = 0;
  let sum = 0;
  let sumAbs = 0;

  for (let y = 1; y < height - 1; y += 1) {
    const prev = (y - 1) * width;
    const curr = y * width;
    const next = (y + 1) * width;
    for (let x = 1; x < width - 1; x += 1) {
      const r =
        (-luminance[prev + x - 1]! +
          2 * luminance[prev + x]! -
          luminance[prev + x + 1]! +
          2 * luminance[curr + x - 1]! -
          4 * luminance[curr + x]! +
          2 * luminance[curr + x + 1]! -
          luminance[next + x - 1]! +
          2 * luminance[next + x]! -
          luminance[next + x + 1]!) /
        4;
      residuals[idxOut++] = r;
      sum += r;
      sumAbs += Math.abs(r);
    }
  }

  const mean = sum / count;
  let m2 = 0;
  let m4 = 0;
  for (let i = 0; i < count; i += 1) {
    const d = residuals[i]! - mean;
    const d2 = d * d;
    m2 += d2;
    m4 += d2 * d2;
  }
  const variance = Math.max(0, m2 / count);
  const excessKurtosis = variance > 1e-9 ? m4 / count / (variance * variance) - 3 : 0;

  return {
    status: "measured",
    method,
    residualVariance: roundTo(variance, 3),
    residualStdDev: roundTo(Math.sqrt(variance), 3),
    residualMeanAbs: roundTo(sumAbs / count, 3),
    residualKurtosis: roundTo(excessKurtosis, 3),
    backendId: "cpu-ts-v1",
  };
}

export class CpuForensicComputeBackend implements ForensicComputeBackend {
  readonly backendId: ComputeBackendId = "cpu-ts-v1";
  readonly capabilities: ComputeCapabilities = {
    frequencyDomain2dDft: true,
    noiseResidualSrm: true,
    spatialAnomalyDetection: true,
    cnnArtifactDetector: false,
    vitForensicBackbone: false,
  };

  computeFrequencySpectrum2d(
    luminance: Float64Array,
    width: number,
    height: number,
  ): FrequencySpectrum2dResult {
    return computeFrequencySpectrum2dCpu(luminance, width, height, 64);
  }

  computeNoiseResidual(
    luminance: Float64Array,
    width: number,
    height: number,
  ): NoiseResidualResult {
    return computeNoiseResidualCpu(luminance, width, height);
  }
}

/**
 * Optional modular GPU compute adapter for future NVIDIA CUDA / Triton / DGX Spark deployment.
 * Fails closed or delegates to CPU fallback without ever requiring GPU hardware at runtime.
 */
export class RemoteGpuComputeBackend {
  readonly backendId: ComputeBackendId = "remote-nvidia-cuda-v1";
  readonly endpointUrl: string | null;
  readonly timeoutMs: number;
  private readonly cpuFallback = new CpuForensicComputeBackend();

  constructor(options?: { endpointUrl?: string | undefined; timeoutMs?: number | undefined }) {
    const envUrl =
      typeof process !== "undefined" ? process.env["FORENSIC_GPU_SERVICE_URL"]?.trim() : undefined;
    this.endpointUrl = options?.endpointUrl?.trim() || envUrl || null;
    this.timeoutMs = options?.timeoutMs ?? 8000;
  }

  isConfigured(): boolean {
    return Boolean(this.endpointUrl);
  }

  getCapabilities(): ComputeCapabilities {
    return {
      frequencyDomain2dDft: true,
      noiseResidualSrm: true,
      spatialAnomalyDetection: true,
      cnnArtifactDetector: this.isConfigured(),
      vitForensicBackbone: this.isConfigured(),
    };
  }

  async runInferenceWithFallback(params: {
    imageBytes: Uint8Array;
    luminance: Float64Array;
    width: number;
    height: number;
  }): Promise<{
    usedBackend: ComputeBackendId;
    frequencySpectrum: FrequencySpectrum2dResult;
    noiseResidual: NoiseResidualResult;
    cnnArtifactScore: number | null;
    vitBackboneScore: number | null;
    fallbackReason?: string | undefined;
  }> {
    if (this.endpointUrl) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await fetch(`${this.endpointUrl.replace(/\/+$/, "")}/v1/forensics/extract`, {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream" },
          body: new Uint8Array(params.imageBytes),
          signal: controller.signal,
        });
        if (res.ok) {
          const payload = (await res.json()) as RemoteGpuInferenceResponse;
          return {
            usedBackend: "remote-nvidia-cuda-v1",
            frequencySpectrum:
              payload.frequencySpectrum ??
              this.cpuFallback.computeFrequencySpectrum2d(
                params.luminance,
                params.width,
                params.height,
              ),
            noiseResidual:
              payload.noiseResidual ??
              this.cpuFallback.computeNoiseResidual(params.luminance, params.width, params.height),
            cnnArtifactScore: payload.cnnArtifactScore ?? null,
            vitBackboneScore: payload.vitBackboneScore ?? null,
          };
        }
      } catch (err) {
        return {
          usedBackend: "cpu-ts-v1",
          frequencySpectrum: this.cpuFallback.computeFrequencySpectrum2d(
            params.luminance,
            params.width,
            params.height,
          ),
          noiseResidual: this.cpuFallback.computeNoiseResidual(
            params.luminance,
            params.width,
            params.height,
          ),
          cnnArtifactScore: null,
          vitBackboneScore: null,
          fallbackReason:
            err instanceof Error ? `GPU backend unreachable: ${err.message}` : "GPU backend failed",
        };
      } finally {
        clearTimeout(timer);
      }
    }

    return {
      usedBackend: "cpu-ts-v1",
      frequencySpectrum: this.cpuFallback.computeFrequencySpectrum2d(
        params.luminance,
        params.width,
        params.height,
      ),
      noiseResidual: this.cpuFallback.computeNoiseResidual(
        params.luminance,
        params.width,
        params.height,
      ),
      cnnArtifactScore: null,
      vitBackboneScore: null,
      fallbackReason: this.isConfigured()
        ? "GPU endpoint returned non-OK status; executed deterministic CPU reference backend."
        : "GPU service unconfigured (FORENSIC_GPU_SERVICE_URL unset); executed CPU reference backend.",
    };
  }
}

export const defaultCpuComputeBackend = new CpuForensicComputeBackend();
