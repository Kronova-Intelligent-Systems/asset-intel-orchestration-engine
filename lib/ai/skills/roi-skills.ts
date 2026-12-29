/**
 * estimate_task_roi: lets an agent or workflow quantify the ROI of the task it just did.
 *
 * It only calculates; it does not write. Finished agent runs are recorded to roi_events by the
 * platform itself, so an agent cannot inflate or duplicate the realized ROI ledger.
 */

import type { SkillContext, SkillDefinition, SkillOutput } from "./types"
import { computeTaskRoi, TASK_TYPES, type TaskType } from "@/lib/roi/task-roi"
import { lookupModelPrice } from "@/lib/roi/record-task-roi"

export const estimateTaskRoi: SkillDefinition = {
  id: "estimate_task_roi",
  name: "Estimate task ROI",
  description:
    "Quantify the ROI of a task: AI cost against the human time and error cost it avoided. Returns net value, ROI percent, and whether each input was measured, configured or a default assumption. Calculation only; nothing is stored.",
  category: "ROI",
  tags: ["roi", "cost", "value", "analytics"],
  status: "live",
  mutates: false,
  dataSources: ["ai_models"],
  limitations:
    "Baseline minutes, hourly rate and review time fall back to platform defaults unless supplied, and the result is then labelled estimated or mixed. Defaults are assumptions, not industry benchmarks.",
  examples: ['{"task_type":"document_review","prompt_tokens":4200,"completion_tokens":900,"model":"gpt-4.1","baseline_minutes":25,"hourly_rate_usd":60}'],
  inputSchema: {
    type: "object",
    required: [],
    properties: {
      task_type: { type: "string", enum: TASK_TYPES, description: "Kind of work, which sets the default human baseline" },
      outcome: { type: "string", enum: ["completed", "failed"], default: "completed" },
      prompt_tokens: { type: "integer", minimum: 0 },
      completion_tokens: { type: "integer", minimum: 0 },
      model: { type: "string", maxLength: 100, description: "ai_models id or model_id, used to price the tokens" },
      tool_cost_usd: { type: "number", minimum: 0, description: "Cost of paid tools and APIs the task called" },
      baseline_minutes: { type: "number", minimum: 0, description: "Minutes a person needs to do this task" },
      hourly_rate_usd: { type: "number", minimum: 0, description: "Loaded hourly cost of that person" },
      review_minutes: { type: "number", minimum: 0, description: "Minutes a person spent checking the output" },
      errors_prevented: { type: "integer", minimum: 0 },
      cost_per_error_usd: { type: "number", minimum: 0 },
    },
  },
  async run(input: Record<string, any>, ctx: SkillContext): Promise<SkillOutput> {
    const { costPer1kTokens } = await lookupModelPrice(ctx.supabase, input.model)
    const roi = computeTaskRoi({
      task_type: TASK_TYPES.includes(input.task_type) ? (input.task_type as TaskType) : undefined,
      outcome: input.outcome === "failed" ? "failed" : "completed",
      prompt_tokens: input.prompt_tokens,
      completion_tokens: input.completion_tokens,
      cost_per_1k_tokens: costPer1kTokens,
      tool_cost_usd: input.tool_cost_usd,
      baseline_minutes: input.baseline_minutes,
      hourly_rate_usd: input.hourly_rate_usd,
      review_minutes: input.review_minutes,
      errors_prevented: input.errors_prevented,
      cost_per_error_usd: input.cost_per_error_usd,
    })

    const roiText = roi.roi_pct === null ? "ROI is undefined because the task cost nothing" : `ROI ${roi.roi_pct}%`
    const defaults = Object.entries(roi.basis)
      .filter(([, source]) => source === "default")
      .map(([field]) => field)

    return {
      summary: `Net value $${roi.net_value_usd} on $${roi.total_cost_usd} of cost (${roiText}), ${roi.minutes_saved} minutes saved. Confidence: ${roi.confidence}.`,
      data: { ...roi },
      warnings: defaults.length
        ? [`These inputs used platform default assumptions: ${defaults.join(", ")}. Supply real values for a measured result.`]
        : undefined,
      dataSources: ["ai_models"],
    }
  },
}

export const roiSkills: SkillDefinition[] = [estimateTaskRoi]
