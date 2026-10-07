import { isUuid, sha256 } from "./scans.server";

export type AssetOwner = {
  user_id: string | null;
  guest_token_hash: string | null;
};

export async function ownsAsset(
  row: AssetOwner,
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
