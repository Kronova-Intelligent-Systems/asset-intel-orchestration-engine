import type { SupabaseClient } from "@supabase/supabase-js"
import { FALLBACK_COST_PER_1K_TOKENS_USD, computeTaskRoi, inferTaskType, type TaskRoiInput, type TaskRoiResult, type TaskType } from "./task-roi"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Looks a model up by ai_models.id or ai_models.model_id and returns its blended price per 1k tokens. */
export async function lookupModelPrice(
  supabase: SupabaseClient,
  model: string | undefined | null,
): Promise<{ modelId: string | null; costPer1kTokens: number | null }> {
  if (!model) return { modelId: null, costPer1kTokens: null }
  const isUuid = UUID.test(model)
  // Gateway ids write versions with dots (claude-sonnet-5.5) while ai_models stores dashes (claude-sonnet-5-5).
  const variants = isUuid ? [model] : [...new Set([model, model.replace(/\./g, "-")])]
  const { data } = await supabase
    .from("ai_models")
    .select("model_id, cost_per_1k_tokens")
    .in(isUuid ? "id" : "model_id", variants)
    .not("cost_per_1k_tokens", "is", null)
    .limit(1)
    .maybeSingle()
  if (!data) return { modelId: model, costPer1kTokens: null }
  return { modelId: data.model_id ?? model, costPer1kTokens: data.cost_per_1k_tokens ?? null }
}

export interface ModelCallUsage {
  /** ai_models.model_id or a gateway id such as claude-sonnet-5.5. */
  model: string
  promptTokens: number
  completionTokens: number
}

/** Prices each model call at its own ai_models rate, so a run that mixes models is not billed at one blended price. */
export async function priceModelCalls(
  supabase: SupabaseClient,
  calls: ModelCallUsage[],
): Promise<{
  ai_cost_usd: number
  prompt_tokens: number
  completion_tokens: number
  ai_cost_priced: boolean
  unpriced_models: string[]
}> {
  const prices = await Promise.all(calls.map((call) => lookupModelPrice(supabase, call.model)))
  let cost = 0
  let promptTokens = 0
  let completionTokens = 0
  let allPriced = calls.length > 0
  const unpriced = new Set<string>()
  calls.forEach((call, index) => {
    const price = prices[index].costPer1kTokens
    if (price === null) {
      allPriced = false
      unpriced.add(call.model)
    }
    cost += ((call.promptTokens + call.completionTokens) / 1000) * (price ?? FALLBACK_COST_PER_1K_TOKENS_USD)
    promptTokens += call.promptTokens
    completionTokens += call.completionTokens
  })
  return {
    ai_cost_usd: cost,
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    ai_cost_priced: allPriced,
    unpriced_models: [...unpriced],
  }
}

export interface RecordTaskRoiParams extends Omit<TaskRoiInput, "cost_per_1k_tokens"> {
  subject_type: "agent_run" | "workflow_run" | "work_order" | "task"
  subject_id?: string
  subject_name?: string
  /** ai_models.id or ai_models.model_id of the model that ran the task. */
  model?: string | null
}

/**
 * Computes ROI for a finished task and stores it in roi_events as the signed-in user.
 * Never throws: ROI is reporting, so a failure here must not fail the run it describes.
 */
export async function recordTaskRoi(
  supabase: SupabaseClient,
  userId: string,
  params: RecordTaskRoiParams,
): Promise<{ recorded: boolean; roi?: TaskRoiResult; error?: string }> {
  try {
    const { modelId, costPer1kTokens } = await lookupModelPrice(supabase, params.model)
    const taskType: TaskType = params.task_type ?? inferTaskType(params.subject_name)
    const roi = computeTaskRoi({ ...params, task_type: taskType, cost_per_1k_tokens: costPer1kTokens })

    const { error } = await supabase.from("roi_events").insert({
      user_id: userId,
      subject_type: params.subject_type,
      subject_id: params.subject_id ?? null,
      subject_name: params.subject_name?.slice(0, 200) ?? null,
      task_type: roi.task_type,
      outcome: roi.outcome,
      model_id: modelId,
      prompt_tokens: Math.max(Math.round(params.prompt_tokens ?? 0), 0),
      completion_tokens: Math.max(Math.round(params.completion_tokens ?? 0), 0),
      ai_cost_usd: roi.ai_cost_usd,
      tool_cost_usd: roi.tool_cost_usd,
      baseline_minutes: roi.baseline_minutes,
      review_minutes: roi.review_minutes,
      hourly_rate_usd: roi.hourly_rate_usd,
      minutes_saved: roi.minutes_saved,
      labor_value_usd: roi.labor_value_usd,
      error_cost_avoided_usd: roi.error_cost_avoided_usd,
      net_value_usd: roi.net_value_usd,
      roi_pct: roi.roi_pct,
      confidence: roi.confidence,
      basis: roi.basis,
    })
    if (error) return { recorded: false, roi, error: error.message }
    return { recorded: true, roi }
  } catch (error) {
    return { recorded: false, error: error instanceof Error ? error.message : "Failed to record ROI" }
  }
}
