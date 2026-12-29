const MAX_METADATA_BYTES = 4096

/** Keys the server writes itself; caller metadata must never be able to overwrite them. */
const RESERVED_KEYS = new Set([
  "executedViaApi",
  "apiKeyId",
  "executionTimeMs",
  "input",
  "status",
  "error",
  "iterations",
  "toolCalls",
  "tokens",
  "assetIds",
  "dataStreamIds",
])

/**
 * Validates caller-supplied metadata: a plain object of bounded size with the server's
 * audit keys removed. Returns null when the value is not acceptable.
 */
export function parseUserMetadata(value: unknown): Record<string, unknown> | null {
  if (value === undefined || value === null) return {}
  if (typeof value !== "object" || Array.isArray(value)) return null
  if (Buffer.byteLength(JSON.stringify(value)) > MAX_METADATA_BYTES) return null

  return Object.fromEntries(Object.entries(value).filter(([key]) => !RESERVED_KEYS.has(key)))
}
