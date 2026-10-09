import type { Tables } from "@/integrations/supabase/types";
import { ownsAsset } from "./asset-ownership";
import {
  ASSET_BUCKET,
  DOWNLOAD_URL_TTL_SECONDS,
  FILE_UPLOAD_LIMITS,
  MAX_VALIDATION_PREFIX_BYTES,
  UPLOAD_AUTHORIZATION_TTL_SECONDS,
  type AnalysisJobStatus,
} from "./assets";
import { validateFilePrefix, validateFileTail, FileValidationError } from "./file-validation";
import { isUuid, sha256 } from "./scans.server";

export type AssetRow = Tables<"file_assets">;
export type JobRow = Tables<"analysis_jobs">;

export async function getOwnedAsset(
  id: string,
  userId: string | null,
  guestToken?: string | null,
): Promise<{ row: AssetRow; db: Awaited<ReturnType<typeof getAdmin>> } | null> {
  if (!isUuid(id)) return null;
  const db = await getAdmin();
  const { data: row, error } = await db.from("file_assets").select("*").eq("id", id).maybeSingle();
  if (error || !row || !(await ownsAsset(row, userId, guestToken))) return null;
  return { row, db };
}

async function getAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export async function claimUploadQuota(
  ipHash: string,
  userId: string | null,
  fileSize: number,
): Promise<string> {
  const db = await getAdmin();
  const { data, error } = await db.rpc("claim_file_upload_quota", {
    p_ip_hash: ipHash,
    p_user_id: userId,
    p_guest: !userId,
    p_file_size: fileSize,
  });
  if (error) {
    if (error.message.includes("Hourly file upload quota exceeded"))
      throw new Error("Too many file uploads in a short time. Please try again later.");
    if (error.message.includes("Daily guest file upload quota exceeded"))
      throw new Error(
        `Guest upload limit of ${FILE_UPLOAD_LIMITS.guestPerDay} files per day reached.`,
      );
    if (
      error.message.includes("Daily file upload quota exceeded") ||
      error.message.includes("bytes quota exceeded")
    )
      throw new Error("Daily file upload limit reached.");
    throw new Error("File upload limits are temporarily unavailable. Please try again.");
  }
  if (!data) throw new Error("File upload limits are temporarily unavailable. Please try again.");
  return data;
}

export async function releaseUploadQuota(claimId: string): Promise<void> {
  try {
    const db = await getAdmin();
    await db.rpc("release_file_upload_quota", { p_claim_id: claimId });
  } catch (error) {
    console.error("Could not release file upload quota reservation", {
      error: error instanceof Error ? error.name : "unknown",
    });
  }
}

export async function consumeUploadQuota(claimId: string): Promise<void> {
  try {
    const db = await getAdmin();
    await db.rpc("consume_file_upload_quota", { p_claim_id: claimId });
  } catch (error) {
    console.error("Could not finalize file upload quota reservation", {
      error: error instanceof Error ? error.name : "unknown",
    });
  }
}

export async function createSignedUploadAuthorization(
  storageKey: string,
): Promise<{ path: string; token: string; url: string; expiresAt: string }> {
  const db = await getAdmin();
  const { data, error } = await db.storage.from(ASSET_BUCKET).createSignedUploadUrl(storageKey);
  if (error || !data?.token) throw new Error("Could not authorize private file storage.");
  const baseUrl = process.env["SUPABASE_URL"]?.replace(/\/+$/, "");
  if (!baseUrl) throw new Error("Could not authorize private file storage.");
  const encodedPath = storageKey.split("/").map(encodeURIComponent).join("/");
  const signedUrl =
    "signedUrl" in data && typeof data.signedUrl === "string"
      ? data.signedUrl
      : `${baseUrl}/storage/v1/object/upload/sign/${ASSET_BUCKET}/${encodedPath}?token=${encodeURIComponent(data.token)}`;
  return {
    path: data.path,
    token: data.token,
    url: signedUrl,
    expiresAt: new Date(Date.now() + UPLOAD_AUTHORIZATION_TTL_SECONDS * 1000).toISOString(),
  };
}

async function readStoredRange(
  storageKey: string,
  start: number,
  end: number,
): Promise<{ bytes: Uint8Array; size: number }> {
  const db = await getAdmin();
  const { data, error } = await db.storage
    .from(ASSET_BUCKET)
    .createSignedUrl(storageKey, DOWNLOAD_URL_TTL_SECONDS);
  if (error || !data?.signedUrl) throw new Error("Stored file could not be inspected.");
  const response = await fetch(data.signedUrl, { headers: { Range: `bytes=${start}-${end}` } });
  if (!response.ok) throw new Error("Stored file could not be inspected.");
  const range = response.headers.get("content-range");
  if (start > 0 && response.status !== 206)
    throw new Error("Storage did not provide safe range metadata.");
  const total = range?.match(/\/(\d+)$/)?.[1];
  if (!total) throw new Error("Storage did not provide safe file metadata.");

  const reader = response.body?.getReader();
  if (!reader) throw new Error("Stored file could not be inspected.");
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (length < end - start + 1) {
      const { value, done } = await reader.read();
      if (done) break;
      const remaining = end - start + 1 - length;
      const chunk = value.slice(0, remaining);
      chunks.push(chunk);
      length += chunk.length;
      if (chunk.length < value.length || length >= MAX_VALIDATION_PREFIX_BYTES) break;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return { bytes, size: Number(total) };
}

async function readStoredPrefix(storageKey: string): Promise<{ bytes: Uint8Array; size: number }> {
  return readStoredRange(storageKey, 0, MAX_VALIDATION_PREFIX_BYTES - 1);
}

async function readStoredTail(storageKey: string, size: number): Promise<Uint8Array> {
  const start = Math.max(0, size - MAX_VALIDATION_PREFIX_BYTES);
  return (await readStoredRange(storageKey, start, size - 1)).bytes;
}

export async function verifyStoredAsset(
  row: AssetRow,
): Promise<{ verifiedMimeType: string; size: number }> {
  const { bytes, size } = await readStoredPrefix(row.storage_key);
  if (size !== row.file_size && row.file_size !== null)
    throw new FileValidationError(
      "size_mismatch",
      "Stored file size does not match the authorized upload.",
    );
  const validation = validateFilePrefix({ bytes, contentType: row.claimed_mime_type });
  const tail = await readStoredTail(row.storage_key, size);
  validateFileTail({ bytes: tail, contentType: row.claimed_mime_type, totalSize: size });
  return { verifiedMimeType: validation.verifiedMimeType, size };
}

export async function transitionAnalysisJob(
  jobId: string,
  status: AnalysisJobStatus,
  failureCode?: string | null,
  failureMessage?: string | null,
  lockedBy?: string | null,
): Promise<boolean> {
  const db = await getAdmin();
  const { data, error } = await db.rpc("transition_analysis_job", {
    p_job_id: jobId,
    p_status: status,
    p_failure_code: failureCode ?? null,
    p_failure_message: failureMessage ?? null,
    p_locked_by: lockedBy ?? null,
  });
  if (error) throw new Error("Analysis job transition failed.");
  return data;
}

export async function cleanupExpiredAssets(now = new Date().toISOString()): Promise<number> {
  const db = await getAdmin();
  const { data: rows, error } = await db
    .from("file_assets")
    .select("id, storage_bucket, storage_key")
    .lt("expires_at", now)
    .in("upload_status", ["authorized", "uploaded", "rejected"]);
  if (error) throw new Error("Expired file cleanup could not be listed.");
  let cleaned = 0;
  for (const row of rows ?? []) {
    const removed = await db.storage.from(row.storage_bucket).remove([row.storage_key]);
    if (removed.error) {
      console.error("Could not remove expired file", { code: removed.error.name ?? "unknown" });
      continue;
    }
    await db
      .from("file_assets")
      .update({ upload_status: "expired", failure_code: null, failure_message: null })
      .eq("id", row.id);
    cleaned += 1;
  }
  return cleaned;
}

export async function guestHash(guestToken: string): Promise<string> {
  return sha256(`guest:${guestToken}`);
}
