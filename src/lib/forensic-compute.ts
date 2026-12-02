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

