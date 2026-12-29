import crypto from "crypto"

const HASH_PREFIX = "sha256:"

/** Client secrets are 256-bit random values, so a plain SHA-256 digest is sufficient to store them. */
export function hashClientSecret(secret: string): string {
  return HASH_PREFIX + crypto.createHash("sha256").update(secret).digest("hex")
}

/**
 * Constant-time check of a presented client secret. Accepts hashed values and legacy plaintext rows
 * so clients registered before hashing was introduced keep working.
 */
export function verifyClientSecret(provided: string | null | undefined, stored: string | null | undefined): boolean {
  if (!provided || !stored) return false
  const expected = stored.startsWith(HASH_PREFIX) ? stored : hashClientSecret(stored)
  const actual = hashClientSecret(provided)
  return crypto.timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
}
