import { describe, expect, it } from "vitest";
import { ownsScan, sha256 } from "@/lib/scans.server";

const guestToken = "11111111-1111-4111-8111-111111111111";
const otherGuestToken = "22222222-2222-4222-8222-222222222222";
const userId = "33333333-3333-4333-8333-333333333333";
const otherUserId = "44444444-4444-4444-8444-444444444444";

describe("scan ownership", () => {
  it("allows the guest session that created a scan to read or delete it", async () => {
    await expect(
      ownsScan(
        { user_id: null, guest_token_hash: await sha256(`guest:${guestToken}`) },
        null,
        guestToken,
      ),
    ).resolves.toBe(true);
  });

  it("denies invalid or different guest tokens", async () => {
    const row = { user_id: null, guest_token_hash: await sha256(`guest:${guestToken}`) };
    await expect(ownsScan(row, null, otherGuestToken)).resolves.toBe(false);
    await expect(ownsScan(row, null, "not-a-uuid")).resolves.toBe(false);
    await expect(ownsScan(row, null, null)).resolves.toBe(false);
  });

  it("allows only the authenticated owner for read and delete authorization", async () => {
    const row = { user_id: userId, guest_token_hash: null };
    await expect(ownsScan(row, userId, null)).resolves.toBe(true);
    await expect(ownsScan(row, otherUserId, null)).resolves.toBe(false);
    await expect(ownsScan(row, null, guestToken)).resolves.toBe(false);
  });
});
