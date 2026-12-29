export const LEARNING_SETTINGS_TYPE = "learning_layer"

export interface LearningLayerSettings {
  /** Master switch. When off, nothing new is written to the learning layer. */
  enabled: boolean
  /** Save every agent and workflow run without needing the per-run toggle. */
  autoSave: boolean
  captureAgents: boolean
  captureWorkflows: boolean
  /** Runs scored below this (0 to 1) are not saved. Runs with no score are always eligible. */
  minSuccessScore: number
  /** Default number of past runs retrieved when none is requested. */
  retrievalTopK: number
  /** Default minimum similarity (0 to 1) for retrieval. */
  retrievalThreshold: number
  /** Master switch. Lets agents and workflows pull similar saved runs from any of your other agents and workflows. */
  crossAgentRetrieval: boolean
  /** Retrieve on every agent and workflow run, without needing the per-run Include learning data option. */
  autoRetrieve: boolean
  /** Entries older than this many days can be pruned. 0 keeps everything. */
  retentionDays: number
  /** Tags added to every saved run. */
  defaultTags: string[]
}

export const DEFAULT_LEARNING_SETTINGS: LearningLayerSettings = {
  enabled: true,
  autoSave: false,
  captureAgents: true,
  captureWorkflows: true,
  minSuccessScore: 0,
  retrievalTopK: 5,
  retrievalThreshold: 0.7,
  crossAgentRetrieval: true,
  autoRetrieve: false,
  retentionDays: 0,
  defaultTags: [],
}

export const LEARNING_LIMITS = {
  topK: { min: 1, max: 20 },
  retentionDays: { min: 0, max: 3650 },
  maxTags: 10,
  maxTagLength: 32,
} as const

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback
}

function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  for (const tag of value) {
    if (typeof tag !== "string") continue
    const trimmed = tag.trim().slice(0, LEARNING_LIMITS.maxTagLength)
    if (trimmed) seen.add(trimmed)
    if (seen.size >= LEARNING_LIMITS.maxTags) break
  }
  return [...seen]
}

/** Accepts anything (including null from a missing row) and returns a complete, in-range settings object. */
export function normalizeLearningSettings(raw: unknown): LearningLayerSettings {
  const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const d = DEFAULT_LEARNING_SETTINGS

  return {
    enabled: bool(input.enabled, d.enabled),
    autoSave: bool(input.autoSave, d.autoSave),
    captureAgents: bool(input.captureAgents, d.captureAgents),
    captureWorkflows: bool(input.captureWorkflows, d.captureWorkflows),
    minSuccessScore: clamp(input.minSuccessScore, 0, 1, d.minSuccessScore),
    retrievalTopK: Math.round(
      clamp(input.retrievalTopK, LEARNING_LIMITS.topK.min, LEARNING_LIMITS.topK.max, d.retrievalTopK),
    ),
    retrievalThreshold: clamp(input.retrievalThreshold, 0, 1, d.retrievalThreshold),
    crossAgentRetrieval: bool(input.crossAgentRetrieval, d.crossAgentRetrieval),
    autoRetrieve: bool(input.autoRetrieve, d.autoRetrieve),
    retentionDays: Math.round(
      clamp(input.retentionDays, LEARNING_LIMITS.retentionDays.min, LEARNING_LIMITS.retentionDays.max, d.retentionDays),
    ),
    defaultTags: cleanTags(input.defaultTags),
  }
}

export interface SaveLearningResult {
  success: boolean
  id?: string
  error?: string
  /** True when the run was valid but the user's learning settings said not to keep it. */
  skipped?: boolean
  reason?: string
}
