import type { NextRequest } from "next/server"
import { apiError } from "@/lib/auth/api-auth"
import { clientKey, consumeRateLimit } from "@/lib/security/rate-limit"

/** Each public run makes real model calls, so the allowance is small and there is a daily ceiling across all visitors. */
const RUNS_PER_VISITOR_PER_HOUR = 5
const RUNS_PER_DAY = 500
const HOUR_SECONDS = 60 * 60
const DAY_SECONDS = 24 * HOUR_SECONDS

/**
 * Counts this visitor's run with an atomic counter, so concurrent requests cannot slip past the limit together.
 * The visitor is identified by the platform-set client address, and the global daily ceiling still caps
 * total spend if a caller manages to rotate addresses.
 * Fails closed when the counter cannot be reached, because an open endpoint here would let anyone spend model credits.
 */
export async function claimPublicRun(request: NextRequest): Promise<Response | null> {
  const visitor = await consumeRateLimit({
    bucket: `public-demo:visitor:${clientKey(request)}`,
    limit: RUNS_PER_VISITOR_PER_HOUR,
    windowSeconds: HOUR_SECONDS,
  })
  if (visitor.unavailable) {
    return apiError("The public demo is temporarily unavailable. Please try again shortly.", 503)
  }
  if (!visitor.allowed) {
    return apiError(
      `You have used the ${RUNS_PER_VISITOR_PER_HOUR} free demo runs for this hour. Create a free account for unlimited runs, or try again later.`,
      429,
    )
  }

  const everyone = await consumeRateLimit({
    bucket: "public-demo:global",
    limit: RUNS_PER_DAY,
    windowSeconds: DAY_SECONDS,
  })
  if (everyone.unavailable) {
    return apiError("The public demo is temporarily unavailable. Please try again shortly.", 503)
  }
  if (!everyone.allowed) {
    return apiError("The public demo has reached its daily limit. Create a free account to keep running it, or come back tomorrow.", 429)
  }

  return null
}
