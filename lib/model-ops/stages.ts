import type { ActionDecision, ActionResult, PlanAction, RunRecord } from "./types"

export type StageState = "done" | "waiting" | "problem" | "idle"

export interface StageView {
  key: "discover" | "plan" | "sign" | "policy" | "auto" | "approval" | "pull-request"
  title: string
  description: string
  state: StageState
  summary: string
}

export interface ActionRow {
  action: PlanAction
  decision?: ActionDecision
  result?: ActionResult
}

const FINISHED = new Set(["applied", "skipped", "stored", "blocked"])

export function actionRows(run: RunRecord): ActionRow[] {
  const decisions = new Map(run.policy.decisions.map((d) => [d.actionId, d]))
  const results = new Map(run.results.map((r) => [r.actionId, r]))
  return run.plan.actions.map((action) => ({ action, decision: decisions.get(action.id), result: results.get(action.id) }))
}

export function pendingApprovals(run: RunRecord): ActionRow[] {
  return actionRows(run).filter((row) => row.decision?.verdict === "approval" && !(row.result && FINISHED.has(row.result.status)))
}

const BASE: Array<Pick<StageView, "key" | "title" | "description">> = [
  { key: "discover", title: "Discover models", description: "List the models each managed provider currently serves." },
  { key: "plan", title: "Probe and plan", description: "Test new and missing models with a live call and propose catalog changes." },
  { key: "sign", title: "Sign the plan", description: "Hash the plan and sign it with the platform post-quantum key (ML-DSA-65)." },
  { key: "policy", title: "Policy check", description: "Classify every action as automatic, needs approval, or blocked." },
  { key: "auto", title: "Apply safe actions", description: "Run the low-risk actions that policy allows without approval." },
  { key: "approval", title: "Human approval", description: "An administrator approves registrations and retirements one by one." },
  { key: "pull-request", title: "Codebase pull request", description: "Open a pull request that updates lib/ai/model-catalog.ts." },
]

export function buildStages(run: RunRecord | null): StageView[] {
  if (!run) return BASE.map((stage) => ({ ...stage, state: "idle", summary: "Not run yet" }))

  const rows = actionRows(run)
  const finished = (row: ActionRow) => !!row.result && FINISHED.has(row.result.status)
  const stage = (key: StageView["key"], state: StageState, summary: string): StageView => {
    const base = BASE.find((b) => b.key === key)!
    return { ...base, state, summary }
  }

  const { listings, notes } = run.plan
  const failedListings = listings.filter((l) => !l.ok)
  const listed = listings.reduce((sum, l) => sum + l.listed, 0)

  const blocked = run.policy.decisions.filter((d) => d.verdict === "blocked").length
  const autoRows = rows.filter((r) => r.decision?.verdict === "auto")
  const approvalRows = rows.filter((r) => r.decision?.verdict === "approval")
  const prRow = rows.find((r) => r.action.kind === "propose_catalog_change")

  const autoFailed = autoRows.some((r) => r.result?.status === "failed")
  const autoOpen = autoRows.filter((r) => !finished(r))
  const approvalOpen = approvalRows.filter((r) => !finished(r))

  return [
    stage(
      "discover",
      listings.length === 0 ? "idle" : failedListings.length > 0 ? "problem" : "done",
      failedListings.length > 0
        ? `${failedListings.map((l) => l.provider).join(", ")} could not be listed`
        : `${listed} models listed across ${listings.length} providers`,
    ),
    stage(
      "plan",
      "done",
      rows.length === 0 ? "No catalog changes needed" : `${rows.length} actions proposed${notes.length ? `, ${notes.length} notes` : ""}`,
    ),
    stage(
      "sign",
      run.signature ? "done" : "problem",
      run.signature ? `Signed by key ${run.signature.keyId.slice(0, 12)}` : "Unsigned: execution will be refused",
    ),
    stage(
      "policy",
      blocked > 0 || run.policy.planViolations.length > 0 ? "problem" : "done",
      `${autoRows.length} automatic, ${approvalRows.length} need approval, ${blocked} blocked`,
    ),
    stage(
      "auto",
      autoRows.length === 0 ? "done" : autoFailed ? "problem" : autoOpen.length > 0 ? "waiting" : "done",
      autoRows.length === 0
        ? "Nothing to apply automatically"
        : autoOpen.length > 0
          ? `${autoOpen.length} of ${autoRows.length} not applied yet`
          : `${autoRows.length} applied`,
    ),
    stage(
      "approval",
      approvalRows.length === 0 ? "done" : approvalOpen.length > 0 ? "waiting" : "done",
      approvalRows.length === 0
        ? "No approvals needed"
        : approvalOpen.length > 0
          ? `${approvalOpen.length} awaiting approval`
          : `${approvalRows.length} approved`,
    ),
    stage(
      "pull-request",
      !prRow ? "done" : prRow.result && FINISHED.has(prRow.result.status) ? "done" : prRow.result?.status === "failed" ? "problem" : "waiting",
      !prRow ? "No code change needed" : (prRow.result?.detail ?? "Opens after approval"),
    ),
  ]
}
