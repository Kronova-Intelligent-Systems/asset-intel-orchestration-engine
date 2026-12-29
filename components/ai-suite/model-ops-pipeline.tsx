"use client"

import { useState, useTransition } from "react"
import useSWR from "swr"
import { AlertTriangle, CheckCircle2, Circle, Clock, Loader2, Play, ShieldCheck } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { approveModelOpsActions, listModelOpsRuns, startModelOpsRun } from "@/app/actions/model-ops-actions"
import { actionRows, buildStages, pendingApprovals, type ActionRow, type StageState } from "@/lib/model-ops/stages"
import type { RunRecord } from "@/lib/model-ops/types"

const STATE_ICON: Record<StageState, { Icon: typeof Circle; className: string; label: string }> = {
  done: { Icon: CheckCircle2, className: "text-green-600 dark:text-green-400", label: "Complete" },
  waiting: { Icon: Clock, className: "text-amber-600 dark:text-amber-400", label: "Waiting" },
  problem: { Icon: AlertTriangle, className: "text-destructive", label: "Needs attention" },
  idle: { Icon: Circle, className: "text-muted-foreground", label: "Not run yet" },
}

const KIND_LABEL: Record<string, string> = {
  register_model: "Register model",
  deactivate_model: "Retire model",
  refresh_listed: "Refresh listed models",
  ensure_cron_job: "Schedule job",
  propose_catalog_change: "Catalog pull request",
}

const RESULT_VARIANT: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  applied: "default",
  stored: "default",
  skipped: "secondary",
  failed: "destructive",
  blocked: "destructive",
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
}

function ActionLine({
  row,
  selectable,
  checked,
  onToggle,
}: {
  row: ActionRow
  selectable: boolean
  checked: boolean
  onToggle: (id: string) => void
}) {
  const { action, decision, result } = row
  const checkboxId = `model-ops-action-${action.id}`
  return (
    <li className="flex items-start gap-3 rounded-md border bg-background/60 p-3">
      {selectable ? (
        <Checkbox id={checkboxId} checked={checked} onCheckedChange={() => onToggle(action.id)} className="mt-0.5" />
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <label htmlFor={selectable ? checkboxId : undefined} className="break-words text-sm font-medium">
          {action.summary}
        </label>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline">{KIND_LABEL[action.kind] ?? action.kind}</Badge>
          <Badge variant="secondary">{action.risk} risk</Badge>
          {decision ? <Badge variant="outline">{decision.verdict === "auto" ? "automatic" : decision.verdict}</Badge> : null}
          {result ? <Badge variant={RESULT_VARIANT[result.status] ?? "secondary"}>{result.status}</Badge> : null}
        </div>
        {decision?.reasons.length ? <p className="text-xs text-muted-foreground">{decision.reasons.join("; ")}</p> : null}
        {result?.detail ? <p className="break-words text-xs text-muted-foreground">{result.detail}</p> : null}
      </div>
    </li>
  )
}

export function ModelOpsPipeline() {
  const { data, mutate, isLoading } = useSWR("model-ops-runs", () => listModelOpsRuns())
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const [approved, setApproved] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  if (!data || !data.success) {
    if (isLoading || !data) return null
    return null
  }

  const runs: RunRecord[] = data.data
  const run = runs.find((r) => r.id === selectedRunId) ?? runs[0] ?? null
  const stages = buildStages(run)
  const rows = run ? actionRows(run) : []
  const open = run ? pendingApprovals(run) : []
  const openIds = new Set(open.map((row) => row.action.id))

  function toggle(id: string) {
    setApproved((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function start(autoApply: boolean) {
    setError(null)
    startTransition(async () => {
      const response = await startModelOpsRun(autoApply)
      if (!response.success) {
        setError(response.error)
        return
      }
      setSelectedRunId(response.data.id)
      setApproved(new Set())
      await mutate()
    })
  }

  function approve() {
    if (!run) return
    const ids = [...approved].filter((id) => openIds.has(id))
    setError(null)
    startTransition(async () => {
      const response = await approveModelOpsActions(run.id, ids)
      if (!response.success) {
        setError(response.error)
        return
      }
      setApproved(new Set())
      await mutate()
    })
  }

  return (
    <Card>
      <CardHeader className="gap-3 pb-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
            Model and codebase update
          </CardTitle>
          <CardDescription>
            Finds new and retired provider models, signs a plan, and applies it under policy. Only administrators can run
            it, and nothing risky changes without approval.
          </CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => start(false)} disabled={isPending}>
            Plan only
          </Button>
          <Button size="sm" onClick={() => start(true)} disabled={isPending}>
            {isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
            {isPending ? "Running" : "Run and apply safe actions"}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        {runs.length > 1 ? (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Previous runs">
            {runs.map((r) => (
              <Button
                key={r.id}
                size="sm"
                variant={r.id === run?.id ? "secondary" : "ghost"}
                onClick={() => {
                  setSelectedRunId(r.id)
                  setApproved(new Set())
                }}
              >
                {formatTime(r.created_at)}
              </Button>
            ))}
          </div>
        ) : null}

        {run ? (
          <p className="text-xs text-muted-foreground">
            Run {run.id.slice(0, 8)} from {formatTime(run.created_at)}, status {run.status.replace(/_/g, " ")}, plan hash{" "}
            {run.plan_hash.slice(0, 12)}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">No runs yet. Start with Plan only to see what would change.</p>
        )}

        <ol className="space-y-0">
          {stages.map((stage, index) => {
            const { Icon, className, label } = STATE_ICON[stage.state]
            return (
              <li key={stage.key} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <Icon className={`size-5 shrink-0 ${className}`} aria-hidden="true" />
                  <span className="sr-only">{label}</span>
                  {index < stages.length - 1 ? <div className="my-1 w-px flex-1 bg-border" /> : null}
                </div>
                <div className="min-w-0 flex-1 pb-4">
                  <p className="text-sm font-medium">{stage.title}</p>
                  <p className="text-xs text-muted-foreground">{stage.description}</p>
                  <p className="mt-1 break-words text-sm">{stage.summary}</p>

                  {stage.key === "plan" && run?.plan.notes.length ? (
                    <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
                      {run.plan.notes.map((note) => (
                        <li key={note}>{note}</li>
                      ))}
                    </ul>
                  ) : null}

                  {stage.key === "auto" || stage.key === "approval" || stage.key === "pull-request" ? (
                    <ul className="mt-2 space-y-2">
                      {rows
                        .filter((row) =>
                          stage.key === "auto"
                            ? row.decision?.verdict === "auto"
                            : stage.key === "pull-request"
                              ? row.action.kind === "propose_catalog_change"
                              : row.decision?.verdict === "approval" && row.action.kind !== "propose_catalog_change",
                        )
                        .map((row) => (
                          <ActionLine
                            key={row.action.id}
                            row={row}
                            selectable={stage.key === "approval" && openIds.has(row.action.id)}
                            checked={approved.has(row.action.id)}
                            onToggle={toggle}
                          />
                        ))}
                    </ul>
                  ) : null}

                  {stage.key === "approval" && open.length > 0 ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Button size="sm" onClick={approve} disabled={isPending || [...approved].every((id) => !openIds.has(id))}>
                        Approve selected
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setApproved(new Set(open.map((row) => row.action.id)))}
                        disabled={isPending}
                      >
                        Select all
                      </Button>
                      <span className="text-xs text-muted-foreground">
                        The pull request action is approved here too, once its models are approved.
                      </span>
                    </div>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ol>
      </CardContent>
    </Card>
  )
}
