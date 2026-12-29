import crypto from "node:crypto"

const VERSION = "v1"

function getKey(): Buffer {
  const secret = process.env.INTEGRATION_ENCRYPTION_KEY ?? process.env.SUPABASE_JWT_SECRET
  if (!secret) {
    throw new Error("No encryption secret is configured")
  }
  return Buffer.from(crypto.hkdfSync("sha256", secret, "kronova-secret-box", "integration-tokens", 32))
}

/** AES-256-GCM. Output is `v1.<iv>.<tag>.<ciphertext>` with base64url segments. */
export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv("aes-256-gcm", getKey(), iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".")
}

export function decryptSecret(payload: string): string {
  const [version, iv, tag, ciphertext] = payload.split(".")
  if (version !== VERSION || !iv || !tag || !ciphertext) {
    throw new Error("Unsupported secret format")
  }
  const decipher = crypto.createDecipheriv("aes-256-gcm", getKey(), Buffer.from(iv, "base64url"))
  decipher.setAuthTag(Buffer.from(tag, "base64url"))
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8")
}

/** PostgREST accepts and returns bytea columns as `\x`-prefixed hex strings. */
export function toByteaHex(value: string): string {
  return `\\x${Buffer.from(value, "utf8").toString("hex")}`
}

export function fromByteaHex(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("\\x")) {
    throw new Error("Unexpected bytea value")
  }
  return Buffer.from(value.slice(2), "hex").toString("utf8")
}
