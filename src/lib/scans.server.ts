// Server-only helpers for scan access, identity and quotas.
import { getRequest } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export const LIMITS = {
  guestPerDay: 10,
  userPerDay: 50,
  perMinutePerIp: 3,
};

export async function sha256(value: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

/** Returns the verified user id if a valid bearer token is present, else null. */
export async function optionalUserId(): Promise<string | null> {
  const req = getRequest();
  const auth = req?.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return null;
  const token = auth.slice(7);
  if (token.split(".").length !== 3) return null;
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) return null;
  const client = createClient<Database>(url, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`)
          h.delete("Authorization");
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
  const { data, error } = await client.auth.getClaims(token);
  if (error || !data?.claims?.sub) return null;
  return data.claims.sub;
}

export async function clientIpHash(): Promise<string> {
  const req = getRequest();
  const ip =
    req?.headers.get("cf-connecting-ip") ??
    req?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown";
  return sha256(`ip:${ip}`);
}

export type ScanOwner = {
  user_id: string | null;
  guest_token_hash: string | null;
};

export async function ownsScan(
  row: ScanOwner,
  userId: string | null,
  guestToken?: string | null,
): Promise<boolean> {
  if (userId) return row.user_id === userId;
  return (
    !row.user_id &&
    isUuid(guestToken) &&
    row.guest_token_hash === (await sha256(`guest:${guestToken}`))
  );
}

export async function claimQuota(
  ipHash: string,
  userId: string | null,
  now = new Date().toISOString(),
): Promise<string> {
  const db = await admin();
  const { data, error } = await db.rpc("claim_scan_quota", {
    p_ip_hash: ipHash,
    p_user_id: userId,
    p_guest: !userId,
    p_now: now,
  });
  if (error) {
    console.error("Could not claim scan quota reservation", {
      code: error.code ?? "unknown",
      message: error.message,
    });
    if (error.message.includes("Per-minute quota exceeded"))
      throw new Error("Too many analyses in a short time. Please wait a minute.");
    if (error.message.includes("Daily guest quota exceeded"))
      throw new Error(
        `Guest limit of ${LIMITS.guestPerDay} analyses per day reached. Sign in for a higher limit.`,
      );
    if (error.message.includes("Daily quota exceeded"))
      throw new Error(`Daily limit of ${LIMITS.userPerDay} analyses reached.`);
    throw new Error("Usage limits are temporarily unavailable. Please try again.");
  }
  if (!data) {
    console.error("claim_scan_quota returned empty data");
    throw new Error("Usage limits are temporarily unavailable. Please try again.");
  }
  return data;
}

export async function releaseQuota(claimId: string): Promise<void> {
  try {
    const db = await admin();
    const { error } = await db.rpc("release_scan_quota", { p_claim_id: claimId });
    if (error)
      console.error("Could not release scan quota reservation", { code: error.code ?? "unknown" });
  } catch (error) {
    console.error("Could not release scan quota reservation", {
      error: error instanceof Error ? error.name : "unknown",
    });
  }
}

export async function consumeQuota(claimId: string): Promise<void> {
  try {
    const db = await admin();
    const { error } = await db.rpc("consume_scan_quota", { p_claim_id: claimId });
    if (error)
      console.error("Could not finalize scan quota reservation", { code: error.code ?? "unknown" });
  } catch (error) {
    console.error("Could not finalize scan quota reservation", {
      error: error instanceof Error ? error.name : "unknown",
    });
  }
}

export async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}
