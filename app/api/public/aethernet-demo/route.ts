/**
 * Signed-out version of the AetherNet live demo, used by the public /demo page.
 *
 * Same event stream as /api/v1/aethernet-demo, with three differences: it needs no account,
 * it only runs the open-source stand-in engine (QUAS and KVS access stays behind the enterprise pilot),
 * and nothing is saved (no A2A task, no ROI row). Each visitor gets a small hourly allowance.
 */

import type { NextRequest } from "next/server"
import { apiError } from "@/lib/auth/api-auth"
import { eventStreamResponse, parseDemoRequest } from "@/lib/aethernet-demo/http"
import { claimPublicRun } from "@/lib/aethernet-demo/public-limit"
import { runDemo } from "@/lib/aethernet-demo/run"
import type { ScenarioId, WorkOrderScenarioId } from "@/lib/aethernet-demo/types"
import { runWorkOrder } from "@/lib/aethernet-demo/work-order"
import { PILOT } from "@/lib/pilot/config"

export const runtime = "nodejs"
export const maxDuration = 120

export async function POST(request: NextRequest) {
  const parsed = await parseDemoRequest(request)
  if (parsed instanceof Response) return parsed
  const { kind, scenario, engine } = parsed

  if (engine !== "standin") {
    return apiError(`AetherNet QUAS and KVS access is provisioned through the enterprise pilot. Learn more at ${PILOT.url}.`, 403)
  }

  const limited = await claimPublicRun(request)
  if (limited) return limited

  const context = { userId: null, supabase: null, engine }

  return eventStreamResponse(
    kind === "work-order" ? runWorkOrder(scenario as WorkOrderScenarioId, context) : runDemo(scenario as ScenarioId, context),
  )
}
