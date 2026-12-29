import type { NextRequest } from "next/server"
import { apiError } from "@/lib/auth/api-auth"
import type { DemoEvent, DemoKind, EngineId, ScenarioId, WorkOrderScenarioId } from "./types"

const SCENARIO_IDS: ScenarioId[] = ["clean", "tamper", "rogue"]
const WORK_ORDER_SCENARIO_IDS: WorkOrderScenarioId[] = ["verified", "violation", "disputed"]

export interface ParsedDemoRequest {
  kind: DemoKind
  scenario: ScenarioId | WorkOrderScenarioId
  engine: EngineId
}

/** Reads and validates the demo request body. An empty or unreadable body runs the clean procurement scenario. */
export async function parseDemoRequest(request: NextRequest): Promise<ParsedDemoRequest | Response> {
  let body: { kind?: unknown; scenario?: unknown; engine?: unknown } | null = null
  try {
    body = await request.json()
  } catch {
    // An empty body runs the clean scenario
  }

  let kind: DemoKind = "procurement"
  if (body?.kind === "work-order") kind = "work-order"
  else if (body?.kind !== undefined && body.kind !== "procurement") return apiError("kind must be procurement or work-order", 400)

  const scenarioIds: readonly string[] = kind === "work-order" ? WORK_ORDER_SCENARIO_IDS : SCENARIO_IDS
  let scenario: ScenarioId | WorkOrderScenarioId = kind === "work-order" ? "verified" : "clean"
  if (typeof body?.scenario === "string" && scenarioIds.includes(body.scenario)) scenario = body.scenario as typeof scenario
  else if (body?.scenario !== undefined) return apiError(`scenario must be ${scenarioIds.join(", ")}`, 400)

  let engine: EngineId = "standin"
  if (body?.engine === "aethernet" || body?.engine === "standin") engine = body.engine
  else if (body?.engine !== undefined) return apiError("engine must be standin or aethernet", 400)

  return { kind, scenario, engine }
}

/** Streams demo events to the browser as server-sent events. */
export function eventStreamResponse(events: AsyncIterable<DemoEvent>): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: DemoEvent) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      try {
        for await (const event of events) send(event)
      } catch (error) {
        console.error("[AetherNet demo] run failed:", error)
        send({ type: "error", message: "The demo run failed unexpectedly. Please try again." })
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  })
}
