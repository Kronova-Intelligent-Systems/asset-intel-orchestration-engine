/**
 * Realized ROI for one finished task (agent run, workflow run, work order or ad hoc task).
 *
 * Pure and dependency-free so agents, workflows, server actions and the UI all compute the
 * same number. Every input records where it came from, so a result never looks more certain
 * than it is:
 *   measured   - taken from the run itself (tokens, outcome, tool cost)
 *   configured - supplied by the caller or the user (baseline minutes, hourly rate)
 *   default    - the platform default below, which is an assumption, not a benchmark
 */

export type TaskType =
  | "general"
  | "document_review"
  | "data_entry"
  | "research"
  | "customer_support"
  | "reconciliation"
  | "code_review"
  | "compliance_check"
  | "crm_outreach"
  | "deidentification"
  | "procurement"

/**
 * Typical minutes a person needs for one unit of each task type. These are starting
 * assumptions, not measured industry data; callers should override them with the user's
 * own figures, and the result is labelled "estimated" while a default is in use.
 */
export const DEFAULT_BASELINE_MINUTES: Record<TaskType, number> = {
  general: 15,
  document_review: 20,
  data_entry: 10,
  research: 45,
  customer_support: 8,
  reconciliation: 30,
  code_review: 25,
  compliance_check: 40,
  crm_outreach: 12,
  deidentification: 35,
  procurement: 90,
}

export const TASK_TYPES = Object.keys(DEFAULT_BASELINE_MINUTES) as TaskType[]

/** Fully loaded hourly cost of the person who would otherwise do the task (assumption). */
export const DEFAULT_HOURLY_RATE_USD = 45

/** Share of the baseline a person still spends checking the AI output (assumption). */
export const DEFAULT_REVIEW_OVERHEAD_PCT = 15

/** Blended USD per 1,000 tokens used only when ai_models has no price for the model (assumption). */
export const FALLBACK_COST_PER_1K_TOKENS_USD = 0.004

export type InputSource = "measured" | "configured" | "default"

export interface TaskRoiInput {
  task_type?: TaskType
  outcome: "completed" | "failed"
  prompt_tokens?: number
  completion_tokens?: number
  /** USD per 1,000 tokens for the model that ran the task, from ai_models.cost_per_1k_tokens. */
  cost_per_1k_tokens?: number | null
  /** AI cost already priced call by call, for runs that used several models. Replaces tokens times one price. */
  ai_cost_usd?: number
  /** True when every call behind ai_cost_usd had a configured model price. */
  ai_cost_priced?: boolean
  /** Cost of paid tools and APIs the run called. */
  tool_cost_usd?: number
  baseline_minutes?: number
  hourly_rate_usd?: number
  /** Minutes a person actually spent reviewing the output. Overrides the default overhead. */
  review_minutes?: number
  /** Count of mistakes the run prevented, with the cost of one such mistake. */
  errors_prevented?: number
  cost_per_error_usd?: number
}

export interface TaskRoiResult {
  task_type: TaskType
  outcome: "completed" | "failed"
  ai_cost_usd: number
  tool_cost_usd: number
  total_cost_usd: number
  baseline_minutes: number
  review_minutes: number
  minutes_saved: number
  hourly_rate_usd: number
  labor_value_usd: number
  error_cost_avoided_usd: number
  net_value_usd: number
  /** Net value as a percent of total cost. Null when the run cost nothing, since the ratio is undefined. */
  roi_pct: number | null
  confidence: "measured" | "mixed" | "estimated"
  basis: Record<string, InputSource>
}

const money = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits

function nonNegative(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined
}

export function computeTaskRoi(input: TaskRoiInput): TaskRoiResult {
  const taskType = input.task_type && input.task_type in DEFAULT_BASELINE_MINUTES ? input.task_type : "general"
  const basis: Record<string, InputSource> = {}

  const promptTokens = nonNegative(input.prompt_tokens)
  const completionTokens = nonNegative(input.completion_tokens)
  const tokens = (promptTokens ?? 0) + (completionTokens ?? 0)
  basis.tokens = promptTokens !== undefined || completionTokens !== undefined ? "measured" : "default"

  const modelPrice = nonNegative(input.cost_per_1k_tokens ?? undefined)
  const price = modelPrice ?? FALLBACK_COST_PER_1K_TOKENS_USD
  const precomputedAiCost = nonNegative(input.ai_cost_usd)
  const priced = precomputedAiCost !== undefined ? input.ai_cost_priced === true : modelPrice !== undefined
  basis.model_price = priced ? "configured" : "default"

  const aiCost = precomputedAiCost ?? (tokens / 1000) * price
  const toolCost = nonNegative(input.tool_cost_usd) ?? 0
  basis.tool_cost = input.tool_cost_usd !== undefined ? "measured" : "default"

  const configuredBaseline = nonNegative(input.baseline_minutes)
  const baselineMinutes = configuredBaseline ?? DEFAULT_BASELINE_MINUTES[taskType]
  basis.baseline_minutes = configuredBaseline !== undefined ? "configured" : "default"

  const configuredRate = nonNegative(input.hourly_rate_usd)
  const hourlyRate = configuredRate ?? DEFAULT_HOURLY_RATE_USD
  basis.hourly_rate = configuredRate !== undefined ? "configured" : "default"

  const measuredReview = nonNegative(input.review_minutes)
  const reviewMinutes = measuredReview ?? (baselineMinutes * DEFAULT_REVIEW_OVERHEAD_PCT) / 100
  basis.review_minutes = measuredReview !== undefined ? "measured" : "default"

  // A failed run saves nothing, but it still cost money and review time is moot.
  const completed = input.outcome === "completed"
  const minutesSaved = completed ? Math.max(baselineMinutes - reviewMinutes, 0) : 0
  const laborValue = (minutesSaved / 60) * hourlyRate

  const errorsPrevented = completed ? (nonNegative(input.errors_prevented) ?? 0) : 0
  const errorCost = nonNegative(input.cost_per_error_usd) ?? 0
  const errorAvoided = errorsPrevented * errorCost
  if (errorsPrevented > 0) basis.error_cost = input.cost_per_error_usd !== undefined ? "configured" : "default"

  const totalCost = aiCost + toolCost
  const netValue = laborValue + errorAvoided - totalCost
  const roiPct = totalCost > 0 ? (netValue / totalCost) * 100 : null

  // The value side (human time and rate) dominates the result, so measured token counts alone
  // must not make a run that rests on default baseline and rate assumptions look measured.
  const valueDriversAreDefaults = basis.baseline_minutes === "default" && basis.hourly_rate === "default"
  const confidence: TaskRoiResult["confidence"] = valueDriversAreDefaults
    ? "estimated"
    : Object.values(basis).every((s) => s !== "default")
      ? "measured"
      : "mixed"

  return {
    task_type: taskType,
    outcome: input.outcome,
    ai_cost_usd: money(aiCost, 6),
    tool_cost_usd: money(toolCost, 6),
    total_cost_usd: money(totalCost, 6),
    baseline_minutes: money(baselineMinutes),
    review_minutes: money(reviewMinutes),
    minutes_saved: money(minutesSaved),
    hourly_rate_usd: money(hourlyRate),
    labor_value_usd: money(laborValue),
    error_cost_avoided_usd: money(errorAvoided),
    net_value_usd: money(netValue),
    roi_pct: roiPct === null ? null : money(roiPct),
    confidence,
    basis,
  }
}

const TASK_KEYWORDS: Array<[RegExp, TaskType]> = [
  [/de-?identif|hipaa|redact/i, "deidentification"],
  [/procure|purchase order|\brfq\b|negotiat/i, "procurement"],
  [/complian|audit|regulat|kyc|aml/i, "compliance_check"],
  [/reconcil|invoice|ledger|payable|receivable/i, "reconciliation"],
  [/crm|lead|outreach|prospect|contact/i, "crm_outreach"],
  [/support|ticket|helpdesk|customer/i, "customer_support"],
  [/code|pull request|review.*(pr|diff)/i, "code_review"],
  [/research|analy[sz]|investigat/i, "research"],
  [/document|contract|summar|review/i, "document_review"],
  [/entry|extract|classif|data/i, "data_entry"],
]

/** Best-effort task type from an agent or workflow name, so automatic recording needs no setup. */
export function inferTaskType(name: string | undefined | null): TaskType {
  if (!name) return "general"
  for (const [pattern, type] of TASK_KEYWORDS) if (pattern.test(name)) return type
  return "general"
}
