"use server"

import { createServerSupabaseClient } from "@/lib/supabase/server"

export interface RealizedRoiBucket {
  key: string
  runs: number
  cost_usd: number
  value_usd: number
  net_value_usd: number
}

export interface RealizedRoiEvent {
  id: string
  subject_type: string
  subject_name: string | null
  task_type: string
  outcome: string
  model_id: string | null
  total_cost_usd: number
  net_value_usd: number
  roi_pct: number | null
  minutes_saved: number
  confidence: "measured" | "mixed" | "estimated"
  created_at: string
}

export interface RealizedRoiSummary {
  runs: number
  completed: number
  failed: number
  total_cost_usd: number
  total_value_usd: number
  net_value_usd: number
  hours_saved: number
  /** Net value over cost across all runs; null when nothing has cost anything yet. */
  roi_pct: number | null
  confidence_counts: Record<"measured" | "mixed" | "estimated", number>
  by_task_type: RealizedRoiBucket[]
  by_subject_type: RealizedRoiBucket[]
  recent: RealizedRoiEvent[]
}

const WINDOW_DAYS = 90
const MAX_EVENTS = 1000

function addToBucket(map: Map<string, RealizedRoiBucket>, key: string, cost: number, value: number) {
  const bucket = map.get(key) ?? { key, runs: 0, cost_usd: 0, value_usd: 0, net_value_usd: 0 }
  bucket.runs += 1
  bucket.cost_usd += cost
  bucket.value_usd += value
  bucket.net_value_usd += value - cost
  map.set(key, bucket)
}

const round = (n: number) => Math.round(n * 100) / 100

function finishBuckets(map: Map<string, RealizedRoiBucket>): RealizedRoiBucket[] {
  return [...map.values()]
    .map((b) => ({ ...b, cost_usd: round(b.cost_usd), value_usd: round(b.value_usd), net_value_usd: round(b.net_value_usd) }))
    .sort((a, b) => b.net_value_usd - a.net_value_usd)
}

/** Realized ROI from roi_events for the signed-in user. Row level security scopes the query. */
export async function getRealizedRoiSummary(): Promise<RealizedRoiSummary | null> {
  const supabase = await createServerSupabaseClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString()
  const { data, error } = await supabase
    .from("roi_events")
    .select(
      "id, subject_type, subject_name, task_type, outcome, model_id, ai_cost_usd, tool_cost_usd, labor_value_usd, error_cost_avoided_usd, net_value_usd, roi_pct, minutes_saved, confidence, created_at",
    )
    .eq("user_id", user.id)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(MAX_EVENTS)

  if (error) {
    console.error("[v0] Failed to load realized ROI:", error.message)
    return null
  }

  const events = data ?? []
  const byTask = new Map<string, RealizedRoiBucket>()
  const bySubject = new Map<string, RealizedRoiBucket>()
  const confidenceCounts = { measured: 0, mixed: 0, estimated: 0 }
  let cost = 0
  let value = 0
  let minutes = 0
  let failed = 0

  for (const e of events) {
    const eventCost = Number(e.ai_cost_usd) + Number(e.tool_cost_usd)
    const eventValue = Number(e.labor_value_usd) + Number(e.error_cost_avoided_usd)
    cost += eventCost
    value += eventValue
    minutes += Number(e.minutes_saved)
    if (e.outcome === "failed") failed += 1
    if (e.confidence in confidenceCounts) confidenceCounts[e.confidence as keyof typeof confidenceCounts] += 1
    addToBucket(byTask, e.task_type, eventCost, eventValue)
    addToBucket(bySubject, e.subject_type, eventCost, eventValue)
  }

  return {
    runs: events.length,
    completed: events.length - failed,
    failed,
    total_cost_usd: round(cost),
    total_value_usd: round(value),
    net_value_usd: round(value - cost),
    hours_saved: round(minutes / 60),
    roi_pct: cost > 0 ? round(((value - cost) / cost) * 100) : null,
    confidence_counts: confidenceCounts,
    by_task_type: finishBuckets(byTask),
    by_subject_type: finishBuckets(bySubject),
    recent: events.slice(0, 15).map((e) => ({
      id: e.id,
      subject_type: e.subject_type,
      subject_name: e.subject_name,
      task_type: e.task_type,
      outcome: e.outcome,
      model_id: e.model_id,
      total_cost_usd: round(Number(e.ai_cost_usd) + Number(e.tool_cost_usd)),
      net_value_usd: Number(e.net_value_usd),
      roi_pct: e.roi_pct === null ? null : Number(e.roi_pct),
      minutes_saved: Number(e.minutes_saved),
      confidence: e.confidence,
      created_at: e.created_at,
    })),
  }
}
