/**
 * In-process denylist for one-time launch tokens and revoked sessions.
 * A restart clears it. Launch tokens are revoked when the browser redeems them.
 */

const revokedJtis = new Set<string>();
const revokedSubs = new Set<string>();

export function revokeJti(jti: string): void {
  revokedJtis.add(jti);
}

export function revokeSub(sub: string): void {
  revokedSubs.add(sub);
}

export function isJtiRevoked(jti: string): boolean {
  return revokedJtis.has(jti);
}

export function isSubRevoked(sub: string): boolean {
  return revokedSubs.has(sub);
}
