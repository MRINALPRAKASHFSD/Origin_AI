import { describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { cleanupExpiredAssets } from "@/lib/assets.server";

const integration = process.env["RUN_SUPABASE_INTEGRATION"] === "1" ? describe : describe.skip;

integration("file infrastructure", () => {
  it("handles storage failures, cleanup, duplicate jobs, and invalid transitions", async () => {
    const url = process.env["SUPABASE_TEST_URL"];
    const key = process.env["SUPABASE_TEST_SERVICE_ROLE_KEY"];
    if (!url || !key) throw new Error("Set dedicated Supabase integration credentials.");

    process.env["SUPABASE_URL"] = url;
    process.env["SUPABASE_SERVICE_ROLE_KEY"] = key;
    const db = createClient(url, key, { auth: { persistSession: false } });
    const id = crypto.randomUUID();
    const assetId = crypto.randomUUID();
    const jobKey = crypto.randomUUID();
    const storageKey = `integration-tests/${id}`;

    const uploaded = await db.storage.from("origin-assets").upload(storageKey, new Blob(["test"]), {
      contentType: "text/plain",
      upsert: false,
    });
    expect(uploaded.error).toBeNull();

    const missing = await db.storage
      .from("origin-assets")
      .download(`integration-tests/missing-${id}`);
    expect(missing.error).not.toBeNull();

    const { error: assetError } = await db.from("file_assets").insert({
      id: assetId,
      user_id: null,
      guest_token_hash: `integration-${id}`,
      storage_bucket: "origin-assets",
      storage_key: storageKey,
      original_filename: "test.txt",
      asset_kind: "document",
      claimed_mime_type: "text/plain",
      file_size: 4,
      upload_status: "uploaded",
      processing_status: "not_started",
      client_request_id: crypto.randomUUID(),
      upload_authorized_until: new Date(Date.now() + 60_000).toISOString(),
      expires_at: new Date(0).toISOString(),
    });
    expect(assetError).toBeNull();

    const first = await db
      .from("analysis_jobs")
      .insert({ asset_id: assetId, idempotency_key: jobKey, status: "queued" })
      .select("id")
      .single();
    expect(first.error).toBeNull();
    const duplicate = await db
      .from("analysis_jobs")
      .insert({ asset_id: assetId, idempotency_key: jobKey, status: "queued" });
    expect(duplicate.error?.code).toBe("23505");

    const invalidTransition = await db.rpc("transition_analysis_job", {
      p_job_id: first.data?.id ?? "",
      p_status: "completed",
    });
    expect(invalidTransition.error).not.toBeNull();

    expect(await cleanupExpiredAssets()).toBe(1);
    expect(await cleanupExpiredAssets()).toBe(0);
    await db.from("file_assets").delete().eq("id", assetId);
  });
});
