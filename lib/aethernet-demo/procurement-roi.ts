import { priceModelCalls, recordTaskRoi } from "@/lib/roi/record-task-roi"
import type { RunContext } from "./run"
import type { DemoResult } from "./types"
import type { CallUsage } from "./work-order-agents"

const dollars = (value: number) => {
  const abs = Math.abs(value)
  const text = abs > 0 && abs < 0.01 ? abs.toFixed(4) : abs.toFixed(2)
  return `${value < 0 ? "-" : ""}$${text}`
}

/**
 * Records realized ROI for one settled procurement run and returns a line for the audit step.
 * Only the real model calls count as cost; escrow and ledger fees are modelled here, so they are not spent money.
 * The attack scenarios are not recorded: a blocked tamper or injection is the system working, not a failed purchase.
 */
export async function recordProcurementRoi(
  ctx: RunContext,
  run: { outcome: DemoResult["outcome"]; calls: CallUsage[]; taskId: string | null; headline: string },
): Promise<{ value: string; recorded: boolean }> {
  if (!ctx.supabase || !ctx.userId) return { value: "Not recorded: sign in to save ROI to your account", recorded: false }
  if (run.outcome !== "settled") return { value: "Not recorded: only settled orders count as completed procurement", recorded: false }
  if (run.calls.length === 0) return { value: "Not recorded: no live model calls ran", recorded: false }

  const { unpriced_models: unpricedModels, ...cost } = await priceModelCalls(ctx.supabase, run.calls)
  const result = await recordTaskRoi(ctx.supabase, ctx.userId, {
    subject_type: "task",
    subject_id: run.taskId ?? undefined,
    subject_name: "Negotiated procurement order (Meridian Aerospace and Helix Precision)",
    task_type: "procurement",
    outcome: "completed",
    ...cost,
  })

  if (!result.roi) return { value: "Not recorded", recorded: false }
  const { net_value_usd, total_cost_usd, confidence } = result.roi
  const label = result.recorded ? "" : " (not saved)"
  const priceNote = unpricedModels.length > 0 ? `; no price for ${unpricedModels.join(", ")}, fallback rate used` : ""
  return {
    value: `${dollars(net_value_usd)} net on ${dollars(total_cost_usd)} of model cost across ${run.calls.length} model calls, ${confidence}${priceNote}${label}`,
    recorded: result.recorded,
  }
}
