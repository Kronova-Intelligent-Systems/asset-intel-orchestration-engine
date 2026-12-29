import { createHash } from "node:crypto"
import { NextResponse, type NextRequest } from "next/server"
import { createAdminSupabaseClient } from "@/lib/supabase/admin"

export interface RateLimitResult {
  allowed: boolean
  limit: number
  remaining: number
  retryAfterSeconds: number
  /** True when the limiter itself could not be reached; callers treat this as a refusal. */
  unavailable?: boolean
}

interface RateLimitOptions {
  /** Identifies what is being limited, e.g. `a2a:user:<id>`. */
  bucket: string
  limit: number
  windowSeconds: number
  /** Number of units this call consumes; a JSON-RPC batch costs one per call. */
  cost?: number
}

/** Hashed so raw addresses are never stored in the counter table. */
export function clientKey(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
  const ip = request.headers.get("x-vercel-forwarded-for") ?? request.headers.get("x-real-ip") ?? forwarded ?? "unknown"
  return createHash("sha256").update(`kronova-rate-limit:${ip}`).digest("hex").slice(0, 32)
}

/**
 * Atomically counts this call against its bucket for the current fixed window.
 * Fails closed: when the counter cannot be reached the call is refused, because an
 * unlimited endpoint is exactly what the limiter exists to prevent.
 */
export async function consumeRateLimit({ bucket, limit, windowSeconds, cost = 1 }: RateLimitOptions): Promise<RateLimitResult> {
  const retryAfterSeconds = windowSeconds - (Math.floor(Date.now() / 1000) % windowSeconds)
  try {
    const supabase = createAdminSupabaseClient()
    const { data, error } = await supabase.rpc("consume_rate_limit", {
      p_bucket: bucket,
      p_window_seconds: windowSeconds,
      p_cost: cost,
    })
    if (error || typeof data !== "number") throw error ?? new Error("Unexpected rate limit response")

    return {
      allowed: data <= limit,
      limit,
      remaining: Math.max(0, limit - data),
      retryAfterSeconds,
    }
  } catch (error) {
    console.error("[rate-limit] limiter unavailable:", error instanceof Error ? error.message : error)
    return { allowed: false, limit, remaining: 0, retryAfterSeconds, unavailable: true }
  }
}

/**
 * Per-API-key quota for the paid execution endpoints, which run model calls on the owner's account.
 * Returns a response to send when the key is over its per-minute or per-day allowance.
 */
export async function enforceExecutionQuota(kind: "agents" | "workflows", apiKeyId: string): Promise<NextResponse | null> {
  const perMinute = await consumeRateLimit({ bucket: `exec:${kind}:key:${apiKeyId}:minute`, limit: 30, windowSeconds: 60 })
  if (!perMinute.allowed) return rateLimitResponse(perMinute)

  const perDay = await consumeRateLimit({ bucket: `exec:${kind}:key:${apiKeyId}:day`, limit: 2000, windowSeconds: 86_400 })
  if (!perDay.allowed) return rateLimitResponse(perDay)

  return null
}

export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    ...(result.allowed ? {} : { "Retry-After": String(result.retryAfterSeconds) }),
  }
}

export function rateLimitResponse(result: RateLimitResult): NextResponse {
  if (result.unavailable) {
    return NextResponse.json(
      { error: "Service temporarily unavailable. Please try again shortly." },
      { status: 503, headers: { "Retry-After": "5" } },
    )
  }
  return NextResponse.json(
    { error: "Rate limit exceeded", retryAfterSeconds: result.retryAfterSeconds },
    { status: 429, headers: rateLimitHeaders(result) },
  )
}
