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

