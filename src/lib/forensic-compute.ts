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

