// Browser-only random guest session token. Only this opaque id is stored locally.
const KEY = "origin-guest-token";

export function getGuestToken(): string | null {
  if (typeof window === "undefined") return null;
  let t = localStorage.getItem(KEY);
  if (!t) {
    t = crypto.randomUUID();
    localStorage.setItem(KEY, t);
  }
  return t;
}
