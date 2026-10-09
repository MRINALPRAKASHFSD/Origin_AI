import { createServerFn } from "@tanstack/react-start";
import { validateUploadMetadata, FileValidationError } from "./file-validation";
import {
  ASSET_BUCKET,
  FILE_RULES,
  isAssetRetentionActive,
  type AssetKind,
  type AnalysisJobStatus,
} from "./assets";
import {
  claimUploadQuota,
  consumeUploadQuota,
  createSignedUploadAuthorization,
  getOwnedAsset,
  guestHash,
  releaseUploadQuota,
  transitionAnalysisJob,
  verifyStoredAsset,
} from "./assets.server";
import { optionalUserId, clientIpHash, isUuid } from "./scans.server";

const RETENTION_DAYS = 7;

type AssetInput = {
  kind: AssetKind;
  filename: string;
  contentType: string;
  size: number;
  clientRequestId: string;
  guestToken?: string | null;
};

async function identity(
  guestToken?: string | null,
): Promise<{ userId: string | null; guestToken: string | null; guestHash: string | null }> {
  const userId = await optionalUserId();
  if (userId) return { userId, guestToken: null, guestHash: null };
  if (!isUuid(guestToken)) throw new Error("Missing guest session. Reload the page and try again.");
  return { userId: null, guestToken, guestHash: await guestHash(guestToken) };
}

export const createAssetUpload = createServerFn({ method: "POST" })
  .inputValidator((input: AssetInput) => input)
  .handler(async ({ data }) => {
    if (!isUuid(data.clientRequestId)) throw new Error("Invalid upload request.");
    const metadata = validateUploadMetadata(data);
    const owner = await identity(data.guestToken);
    const ipHash = await clientIpHash();
    const quotaClaimId = await claimUploadQuota(ipHash, owner.userId, metadata.size);
    const assetId = crypto.randomUUID();
    const storageKey = `assets/${owner.userId ?? owner.guestHash!.slice(0, 32)}/${assetId}/${crypto.randomUUID()}`;
    const now = Date.now();
    const uploadAuthorizedUntil = new Date(now + 10 * 60 * 1000).toISOString();
    const expiresAt = new Date(now + RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const db = await (await import("./scans.server")).admin();

    try {
      const { error } = await db.from("file_assets").insert({
        id: assetId,
        user_id: owner.userId,
        guest_token_hash: owner.guestHash,
        storage_bucket: ASSET_BUCKET,
        storage_key: storageKey,
        original_filename: metadata.filename,
        asset_kind: data.kind,
        claimed_mime_type: metadata.contentType,
        file_size: metadata.size,
        upload_status: "authorized",
        processing_status: "not_started",
        client_request_id: data.clientRequestId,
        upload_authorized_until: uploadAuthorizedUntil,
        expires_at: expiresAt,
      });
      if (error) throw new Error("Could not create a private file record.");

      const upload = await createSignedUploadAuthorization(storageKey);
      await consumeUploadQuota(quotaClaimId);
      return {
        assetId,
        bucket: ASSET_BUCKET,
        path: upload.path,
        token: upload.token,
        url: upload.url,
        expiresAt: upload.expiresAt,
        maxBytes: FILE_RULES[data.kind].maxBytes,
      };
    } catch (error) {
      await releaseUploadQuota(quotaClaimId);
      await db
        .from("file_assets")
        .update({
          upload_status: "rejected",
          failure_code: "authorization_failed",
          failure_message: "Upload authorization failed.",
        })
        .eq("id", assetId);
      if (error instanceof FileValidationError) throw new Error("File could not be authorized.");
      if (error instanceof Error && error.message === "Could not create a private file record.")
        throw error;
      throw new Error("Could not authorize private file storage.");
    }
  });

export const completeAssetUpload = createServerFn({ method: "POST" })
  .inputValidator((input: { assetId: string; guestToken?: string | null }) => input)
  .handler(async ({ data }) => {
    const owner = await identity(data.guestToken);
    const owned = await getOwnedAsset(data.assetId, owner.userId, owner.guestToken);
    if (!owned) throw new Error("File not found.");
    if (
      owned.row.upload_status === "uploaded" &&
      owned.row.verified_mime_type &&
      owned.row.file_size !== null
    ) {
      return {
        assetId: owned.row.id,
        status: "uploaded" as const,
        verifiedMimeType: owned.row.verified_mime_type,
        size: owned.row.file_size,
      };
    }
    if (
      owned.row.upload_status !== "authorized" ||
      new Date(owned.row.upload_authorized_until).getTime() < Date.now()
    ) {
      throw new Error("Upload authorization expired. Start again.");
    }

    try {
      const verified = await verifyStoredAsset(owned.row);
      const { error } = await owned.db
        .from("file_assets")
        .update({
          upload_status: "uploaded",
          verified_mime_type: verified.verifiedMimeType,
          file_size: verified.size,
          failure_code: null,
          failure_message: null,
        })
        .eq("id", owned.row.id);
      if (error) throw new Error("Could not finalize file upload.");
      return {
        assetId: owned.row.id,
        status: "uploaded" as const,
        verifiedMimeType: verified.verifiedMimeType,
        size: verified.size,
      };
    } catch (error) {
      const code =
        error instanceof FileValidationError ? error.code : "storage_verification_failed";
      await owned.db
        .from("file_assets")
        .update({
          upload_status: "rejected",
          failure_code: code,
          failure_message: "File failed server-side validation.",
        })
        .eq("id", owned.row.id);
      throw new Error("File failed server-side validation.");
    }
  });

export const createAnalysisJob = createServerFn({ method: "POST" })
  .inputValidator(
    (input: { assetId: string; idempotencyKey: string; guestToken?: string | null }) => input,
  )
  .handler(async ({ data }) => {
    if (!isUuid(data.idempotencyKey)) throw new Error("Invalid job request.");
    const owner = await identity(data.guestToken);
    const owned = await getOwnedAsset(data.assetId, owner.userId, owner.guestToken);
    if (!owned || owned.row.upload_status !== "uploaded")
      throw new Error("Uploaded file is not ready for processing.");
    if (new Date(owned.row.expires_at).getTime() < Date.now())
      throw new Error("File retention period has expired.");

    const db = owned.db;
    const { data: existing } = await db
      .from("analysis_jobs")
      .select("*")
      .eq("idempotency_key", data.idempotencyKey)
      .maybeSingle();
    if (existing) {
      if (existing.asset_id !== owned.row.id) throw new Error("Invalid job request.");
      return { jobId: existing.id, status: existing.status as AnalysisJobStatus };
    }

    const { data: job, error } = await db
      .from("analysis_jobs")
      .insert({ asset_id: owned.row.id, idempotency_key: data.idempotencyKey, status: "queued" })
      .select("*")
      .single();
    if (error || !job) {
      const { data: raced } = await db
        .from("analysis_jobs")
        .select("*")
        .eq("idempotency_key", data.idempotencyKey)
        .maybeSingle();
      if (raced?.asset_id === owned.row.id)
        return { jobId: raced.id, status: raced.status as AnalysisJobStatus };
      throw new Error("Could not create analysis job.");
    }
    await db.from("file_assets").update({ processing_status: "queued" }).eq("id", owned.row.id);
    return { jobId: job.id, status: job.status as AnalysisJobStatus };
  });

export const cancelAnalysisJob = createServerFn({ method: "POST" })
  .inputValidator((input: { jobId: string; guestToken?: string | null }) => input)
  .handler(async ({ data }) => {
    if (!isUuid(data.jobId)) throw new Error("Job not found.");
    const owner = await identity(data.guestToken);
    const db = await (await import("./scans.server")).admin();
    const { data: job } = await db
      .from("analysis_jobs")
      .select("*")
      .eq("id", data.jobId)
      .maybeSingle();
    if (!job) throw new Error("Job not found.");
    const owned = await getOwnedAsset(job.asset_id, owner.userId, owner.guestToken);
    if (!owned) throw new Error("Job not found.");
    const changed = await transitionAnalysisJob(job.id, "cancelled");
    if (!changed) throw new Error("Job cannot be cancelled.");
    return { jobId: job.id, status: "cancelled" as const };
  });

export const getAssetDownloadUrl = createServerFn({ method: "POST" })
  .inputValidator((input: { assetId: string; guestToken?: string | null }) => input)
  .handler(async ({ data }) => {
    const owner = await identity(data.guestToken);
    const owned = await getOwnedAsset(data.assetId, owner.userId, owner.guestToken);
    if (
      !owned ||
      owned.row.upload_status !== "uploaded" ||
      !isAssetRetentionActive(owned.row.expires_at)
    )
      throw new Error("File not found.");
    const { data: signed, error } = await owned.db.storage
      .from(owned.row.storage_bucket)
      .createSignedUrl(owned.row.storage_key, 60);
    if (error || !signed?.signedUrl) throw new Error("File download is unavailable.");
    return { url: signed.signedUrl, expiresInSeconds: 60 };
  });
