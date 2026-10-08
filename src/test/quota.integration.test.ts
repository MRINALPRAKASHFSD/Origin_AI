import { describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";

const enabled = process.env["RUN_SUPABASE_INTEGRATION"] === "1";
const integration = enabled ? describe : describe.skip;

integration("atomic scan quota claims", () => {
  it("allows only the configured concurrent burst", async () => {
    const url = process.env["SUPABASE_TEST_URL"];
    const key = process.env["SUPABASE_TEST_SERVICE_ROLE_KEY"];
    if (!url || !key)
      throw new Error(
        "Set SUPABASE_TEST_URL and SUPABASE_TEST_SERVICE_ROLE_KEY for integration tests.",
      );

    const db = createClient(url, key, { auth: { persistSession: false } });
    const ipHash = `quota-test-${crypto.randomUUID()}`;
    const claims = await Promise.all(
      Array.from({ length: 4 }, () =>
        db.rpc("claim_scan_quota", {
          p_ip_hash: ipHash,
          p_user_id: null,
          p_guest: true,
          p_now: new Date().toISOString(),
        }),
      ),
    );

    expect(claims.filter(({ data }) => data !== null).length).toBe(3);
    expect(claims.filter(({ error }) => error !== null).length).toBe(1);

    await Promise.all(
      claims
        .map(({ data }) => data)
        .filter((claimId): claimId is string => Boolean(claimId))
        .map((claimId) => db.rpc("release_scan_quota", { p_claim_id: claimId })),
    );
  });
});
