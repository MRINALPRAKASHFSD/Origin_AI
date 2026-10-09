export const ASSET_BUCKET = "origin-assets";
export const UPLOAD_AUTHORIZATION_TTL_SECONDS = 10 * 60;
export const DOWNLOAD_URL_TTL_SECONDS = 60;
export const MAX_VALIDATION_PREFIX_BYTES = 64 * 1024;

export type AssetKind = "image" | "document" | "video";
export type UploadStatus = "authorized" | "uploaded" | "rejected" | "expired" | "deleted";
export type ProcessingStatus =
  | "not_started"
  | "queued"
  | "processing"
  | "completed"
  | "completed_with_limitations"
  | "failed"
  | "cancelled";
export type AnalysisJobStatus =
  | "created"
  | "uploading"
  | "uploaded"
  | "queued"
  | "processing"
  | "completed"
  | "completed_with_limitations"
  | "failed"
  | "cancelled";

export const FILE_RULES: Record<AssetKind, { maxBytes: number; mimeTypes: readonly string[] }> = {
  image: {
    maxBytes: 10 * 1024 * 1024,
    mimeTypes: ["image/jpeg", "image/png", "image/webp"],
  },
  document: {
    maxBytes: 20 * 1024 * 1024,
    mimeTypes: [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "text/plain",
    ],
  },
  video: {
    maxBytes: 200 * 1024 * 1024,
    mimeTypes: ["video/mp4", "video/webm", "video/quicktime"],
  },
};

export const FILE_UPLOAD_LIMITS = {
  guestPerDay: 5,
  userPerDay: 20,
  perHourPerIp: 10,
  guestBytesPerDay: 500 * 1024 * 1024,
  userBytesPerDay: 2 * 1024 * 1024 * 1024,
};

export function isAssetRetentionActive(expiresAt: string, now = Date.now()): boolean {
  return Number.isFinite(new Date(expiresAt).getTime()) && new Date(expiresAt).getTime() > now;
}
