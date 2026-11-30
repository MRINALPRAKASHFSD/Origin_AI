import { createServerFn } from "@tanstack/react-start";
import {
  MAX_IMAGE_BYTES,
  ALLOWED_IMAGE_MIME_TYPES,
  type AllowedImageMimeType,
  type ImageAnalysisResult,
} from "./image-analysis";
import { validateFilePrefix, validateFileTail, FileValidationError } from "./file-validation";
import { AnalysisProviderError } from "./ai-gateway";
import { callImageAnalysisProvider } from "./image-gateway";
import { persistScan, ScanPersistenceError } from "./scan-persistence";
import { ASSET_BUCKET } from "./assets";

export interface AnalyzeImageInput {
  base64: string;
  filename: string;
  contentType: string;
  size: number;
  guestToken?: string | null;
}

interface ValidatedAnalyzeImageData {
  imageBytes?: Uint8Array;
  base64?: string;
  filename: string;
  contentType: string;
  size: number;
  guestToken: string | null;
}

function decodeBase64ToUint8Array(base64: string): Uint8Array {
  const cleanBase64 = base64.replace(/^data:[^;]+;base64,/, "").trim();
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(cleanBase64, "base64"));
  }
  const binary = atob(cleanBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function isFormData(value: unknown): value is FormData {
  return typeof FormData !== "undefined" && value instanceof FormData;
}

export const analyzeImage = createServerFn({ method: "POST" })
  .validator(async (input: FormData): Promise<ValidatedAnalyzeImageData> => {
    const rawInput: unknown = input;
    if (isFormData(rawInput)) {
      const fileEntry = rawInput.get("file");
      if (!(fileEntry instanceof Blob)) {
        throw new Error("Image file is required.");
      }
      const rawName =
        "name" in fileEntry && typeof fileEntry.name === "string" ? fileEntry.name : "upload";
      const filename = rawName.trim() || "upload";
      const contentType = fileEntry.type.trim();
      if (!ALLOWED_IMAGE_MIME_TYPES.includes(contentType as AllowedImageMimeType)) {
        throw new Error("This image format is not supported. Please upload JPG, PNG, or WebP.");
      }
      if (fileEntry.size <= 0) {
        throw new Error("The selected image is empty (0 bytes).");
      }
      if (fileEntry.size > MAX_IMAGE_BYTES) {
        throw new Error("File exceeds the permitted size limit (10 MB).");
      }
      const guestEntry = rawInput.get("guestToken");
      const guestToken = typeof guestEntry === "string" && guestEntry.trim() ? guestEntry : null;
      const imageBytes = new Uint8Array(await fileEntry.arrayBuffer());
      return {
        imageBytes,
        filename,
        contentType,
        size: fileEntry.size,
        guestToken,
      };
    }

    const legacy = rawInput as Partial<AnalyzeImageInput> | null | undefined;
    if (!legacy || typeof legacy !== "object") throw new Error("Invalid image request.");
    if (typeof legacy.filename !== "string" || !legacy.filename.trim()) {
      throw new Error("Filename is required.");
    }
    if (typeof legacy.contentType !== "string" || !legacy.contentType.trim()) {
      throw new Error("Content type is required.");
    }
    if (!ALLOWED_IMAGE_MIME_TYPES.includes(legacy.contentType as AllowedImageMimeType)) {
      throw new Error("This image format is not supported. Please upload JPG, PNG, or WebP.");
    }
    if (typeof legacy.size !== "number" || legacy.size <= 0) {
      throw new Error("The selected image is empty (0 bytes).");
    }
    if (legacy.size > MAX_IMAGE_BYTES) {
      throw new Error("File exceeds the permitted size limit (10 MB).");
    }
    if (typeof legacy.base64 !== "string" || !legacy.base64.trim()) {
      throw new Error("Image data is required.");
    }
    return {
      base64: legacy.base64,
      filename: legacy.filename,
      contentType: legacy.contentType,
      size: legacy.size,
      guestToken: legacy.guestToken ?? null,
    };
  })
  .handler(async ({ data }) => {
    const startTime = Date.now();
    const s = await import("./scans.server");
    const normMod = await import("./image-normalization");
    const userId = await s.optionalUserId();

    if (!userId && !s.isUuid(data.guestToken)) {
      throw new Error("Missing guest session. Reload the page and try again.");
    }
    const guestHash = userId ? null : await s.sha256(`guest:${data.guestToken}`);
    const ipHash = await s.clientIpHash();
    const db = await s.admin();

    const rawApiKey =
      process.env["AI_GATEWAY_API_KEY"] ?? process.env["API_KEY"] ?? process.env["OPENAI_API_KEY"];
    if (!rawApiKey || !rawApiKey.trim()) {
      throw new Error("The detection service is not configured. Missing AI_GATEWAY_API_KEY.");
    }
    const apiKey = rawApiKey.trim().replace(/^<|>$/g, "").trim();

    // 1. Quota reservation BEFORE inference
    const quotaClaimId = await s.claimQuota(ipHash, userId);
    let quotaConsumed = false;
    let createdStorageKey: string | null = null;
    let createdAssetId: string | null = null;
    const scanId = crypto.randomUUID();
    const requestId = crypto.randomUUID();

    try {
      const valStart = Date.now();
      // 2. Obtain raw image bytes (directly from FormData or decoded from base64 fallback)
      const imageBytes = data.imageBytes ?? decodeBase64ToUint8Array(data.base64 ?? "");

      if (imageBytes.length === 0) {
        throw new normMod.ImageValidationError("The selected image is empty (0 bytes).");
      }
      if (imageBytes.length > MAX_IMAGE_BYTES) {
        throw new normMod.ImageValidationError("File exceeds the permitted size limit (10 MB).");
      }

      // 3. Deep binary prefix, extension, and magic byte verification
      const prefixValidation = validateFilePrefix({
        bytes: imageBytes,
        contentType: data.contentType,
        filename: data.filename,
        enforceMinDimensions: true,
      });

      // 4. Validate file tail / completeness
      validateFileTail({
        bytes: imageBytes,
        contentType: data.contentType,
        totalSize: imageBytes.length,
      });
      const validationMs = Date.now() - valStart;

      // 5. Deep inspection and server-side normalization
      const normStart = Date.now();
      const norm = await normMod.inspectAndNormalizeImage({
        imageBytes,
        claimedMimeType: data.contentType,
        filename: data.filename,
      });
      const normalizationMs = Date.now() - normStart;

      // 6. Store original unchanged image in private bucket (origin-assets)
      const uploadStart = Date.now();
      const ownerNamespace = userId ?? guestHash!.slice(0, 32);
      createdAssetId = crypto.randomUUID();
      createdStorageKey = `assets/${ownerNamespace}/${scanId}/${crypto.randomUUID()}`;

      const { error: storageError } = await db.storage
        .from(ASSET_BUCKET)
        .upload(createdStorageKey, imageBytes, {
          contentType: prefixValidation.verifiedMimeType,
          upsert: false,
        });

      if (storageError) {
        throw new Error("Could not authorize private file storage.");
      }

      // Record asset in file_assets for tracking and retention
      const nowIso = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      await db.from("file_assets").insert({
        id: createdAssetId,
        user_id: userId,
        guest_token_hash: guestHash,
        storage_bucket: ASSET_BUCKET,
        storage_key: createdStorageKey,
        original_filename: data.filename,
        asset_kind: "image",
        claimed_mime_type: data.contentType,
        verified_mime_type: prefixValidation.verifiedMimeType,
        file_size: imageBytes.length,
        upload_status: "uploaded",
        processing_status: "completed",
        client_request_id: requestId,
        upload_authorized_until: nowIso,
        expires_at: expiresAt,
      });
      const uploadMs = Date.now() - uploadStart;

      // 7. Call AI Analysis Service (Vision) using normalized inference representation
      const inferStart = Date.now();
      const result: ImageAnalysisResult = await callImageAnalysisProvider({
        apiKey,
        imageBytes: norm.normalizedBytes,
        contentType: norm.normalizedMimeType,
        filename: data.filename,
        fileSize: imageBytes.length,
        width: norm.normalizedWidth,
        height: norm.normalizedHeight,
        requestId,
        fileProperties: norm.originalProperties,
        structuralMetrics: norm.structuralMetrics,
        contentModality: norm.contentModality,
        metricApplicability: norm.metricApplicability,
        measuredMetrics: norm.measuredMetrics,
        anomalyDetection: norm.anomalyDetection,
      });
      const inferenceMs = Date.now() - inferStart;

      // 8. Attach storage metadata & telemetry
      const persistStart = Date.now();
      result.analysisStatus = "COMPLETED";
      result.storage = {
        assetId: createdAssetId,
        storageKey: createdStorageKey,
        isPrivate: true,
      };
      result.timings = {
        validationMs,
        normalizationMs,
        uploadMs,
        inferenceMs,
        persistenceMs: 0,
        totalMs: Date.now() - startTime,
      };

      const title = `Image: ${data.filename} (${norm.originalProperties.width}×${norm.originalProperties.height})`;
      const inputTextJson = JSON.stringify({
        filename: data.filename,
        width: norm.originalProperties.width,
        height: norm.originalProperties.height,
        mimeType: norm.originalProperties.mimeType,
        fileSize: imageBytes.length,
        aspectRatio: norm.originalProperties.aspectRatio,
        megapixels: norm.originalProperties.megapixels,
        colorSpace: norm.originalProperties.colorSpace,
        storageKey: createdStorageKey,
      });

      // 9. Persist to public.scans
      await persistScan(db, {
        id: scanId,
        user_id: userId,
        guest_token_hash: guestHash,
        ip_hash: ipHash,
        title,
        input_text: inputTextJson,
        verdict: result.verdict,
        ai_likelihood: result.ai_likelihood,
        confidence: result.confidence,
        result: result as never,
        model: "AI Analysis Service",
      });

      result.timings.persistenceMs = Date.now() - persistStart;
      result.timings.totalMs = Date.now() - startTime;

      // 10. Consume quota on success
      await s.consumeQuota(quotaClaimId);
      quotaConsumed = true;

      return { id: scanId };
    } catch (error) {
      // 11. Quota rollback and storage cleanup on failure
      if (!quotaConsumed) {
        await s.releaseQuota(quotaClaimId);
      }
      if (createdStorageKey) {
        await db.storage
          .from(ASSET_BUCKET)
          .remove([createdStorageKey])
          .catch(() => undefined);
      }
      if (createdAssetId) {
        try {
          const failureCode =
            error instanceof normMod.ImagePipelineError
              ? error.status
              : error instanceof FileValidationError
                ? "FAILED_VALIDATION"
                : error instanceof AnalysisProviderError
                  ? error.kind === "timeout"
                    ? "FAILED_TIMEOUT"
                    : "FAILED_UPSTREAM"
                  : "FAILED_PROCESSING";

          await db
            .from("file_assets")
            .update({
              upload_status: "rejected",
              failure_code: failureCode,
              failure_message: error instanceof Error ? error.message : "Processing failed",
            })
            .eq("id", createdAssetId);
        } catch {
          // Ignore cleanup errors on failure boundary
        }
      }

      if (
        error instanceof normMod.UnsupportedImageInputError ||
        error instanceof normMod.CorruptImageError ||
        error instanceof normMod.ImageValidationError ||
        error instanceof normMod.ImageTimeoutError ||
        error instanceof normMod.ImageUpstreamError
      ) {
        throw new Error(error.message);
      }

      if (error instanceof FileValidationError) {
        throw new Error(error.message);
      }
      if (error instanceof ScanPersistenceError) {
        throw error;
      }
      if (error instanceof AnalysisProviderError) {
        console.error("AI image analysis error", {
          requestId,
          kind: error.kind,
          status: error.status ?? "none",
        });
        if (error.kind === "timeout") {
          throw new Error(
            "Analysis timed out before a valid result was received. Please try again.",
          );
        }
        if (error.status === 429) {
          throw new Error("The analysis service is busy. Please try again in a minute.");
        }
        if (error.status === 401 || error.status === 403 || (error.status && error.status >= 500)) {
          throw new Error(
            "The analysis service is temporarily unavailable. Please try again later.",
          );
        }
        if (error.status === 400 || error.status === 413 || error.status === 422) {
          throw new Error(
            "The analysis service could not process this image payload. Please try another image.",
          );
        }
        if (error.kind === "incomplete") {
          throw new Error(
            "The image was uploaded successfully, but forensic analysis could not be completed.",
          );
        }
      }

      if (error instanceof Error && error.message) {
        throw error;
      }
      throw new Error(
        "The image was uploaded successfully, but forensic analysis could not be completed.",
      );
    }
  });
