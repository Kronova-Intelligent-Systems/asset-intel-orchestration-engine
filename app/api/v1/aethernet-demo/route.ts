/**
 * Kronova v1 AetherNet live demo.
 *
 * POST streams server-sent events while two LLM agents negotiate, seal, route and settle a purchase order
 * over a post-quantum A2A pipeline. Body: { "scenario": "clean" | "tamper" | "rogue" }.
 *
 * With { "kind": "work-order" } it instead runs a regulated work order: a worker agent delivers, a QA panel signs verdicts
 * that cite the regulation, and escrow settles on a confidence-gated decision. Scenarios: verified | violation | disputed.
 *
 * This is the signed-in version: runs are saved as A2A tasks and ROI rows. The signed-out version is /api/public/aethernet-demo.
 */

import type { NextRequest } from "next/server"
import { createAdminSupabaseClient } from "@/lib/supabase/admin"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import { validateAPIAuth, apiError } from "@/lib/auth/api-auth"
import { engineReadyFor } from "@/lib/aethernet-demo/engine"
import { eventStreamResponse, parseDemoRequest } from "@/lib/aethernet-demo/http"
import { runDemo } from "@/lib/aethernet-demo/run"
import type { ScenarioId, WorkOrderScenarioId } from "@/lib/aethernet-demo/types"
import { runWorkOrder } from "@/lib/aethernet-demo/work-order"
import { PILOT } from "@/lib/pilot/config"
import { consumeRateLimit, rateLimitResponse } from "@/lib/security/rate-limit"

export const runtime = "nodejs"
export const maxDuration = 120

const MIN_INTERVAL_SECONDS = 6

export async function POST(request: NextRequest) {
  const auth = await validateAPIAuth(request, ["write:agents"])
  if (!auth.authenticated || !auth.userId) return apiError(auth.error || "Authentication failed", auth.status || 401)

  const parsed = await parseDemoRequest(request)
  if (parsed instanceof Response) return parsed
  const { kind, scenario, engine } = parsed

  if (kind === "procurement" && engine === "aethernet") {
    const {
      data: { user },
    } = await (await createServerSupabaseClient()).auth.getUser()
    const ready = await engineReadyFor({ id: auth.userId, email: user?.email })
    if (!ready) {
      return apiError(`AetherNet QUAS and KVS access is provisioned through the enterprise pilot. Learn more at ${PILOT.url}.`, 403)
    }
  }

  const spacing = await consumeRateLimit({ bucket: `demo:user:${auth.userId}:spacing`, limit: 1, windowSeconds: MIN_INTERVAL_SECONDS })
  if (!spacing.allowed && spacing.unavailable) return rateLimitResponse(spacing)
  if (!spacing.allowed) return apiError("A demo run just started. Wait a few seconds before running another.", 429)

  const hourly = await consumeRateLimit({ bucket: `demo:user:${auth.userId}:hour`, limit: 30, windowSeconds: 3600 })
  if (!hourly.allowed) return rateLimitResponse(hourly)

  const supabase = auth.authMethod === "api_key" ? createAdminSupabaseClient() : await createServerSupabaseClient()
  const context = { userId: auth.userId, supabase, engine }

  return eventStreamResponse(
    kind === "work-order" ? runWorkOrder(scenario as WorkOrderScenarioId, context) : runDemo(scenario as ScenarioId, context),
  )
}
