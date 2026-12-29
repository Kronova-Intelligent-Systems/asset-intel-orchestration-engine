"use client"

import { useState, useTransition } from "react"
import useSWR from "swr"
import { Brain, Loader2, Save, Trash2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { useToast } from "@/components/ui/use-toast"
import { getLearningStats } from "@/app/actions/learning-layer-actions"
import { applyLearningRetention, saveLearningLayerSettings } from "@/app/actions/learning-layer-settings-actions"
import { LEARNING_LIMITS, type LearningLayerSettings } from "@/lib/ai/learning-layer-settings"
import { useLearningLayerSettings } from "@/lib/hooks/use-learning-layer-settings"
import { LearningLayerExplorer } from "./learning-layer-explorer"

const STATS_KEY = "learning-layer-stats"

interface StatsRow {
  execution_type: string
  total_executions: number
  avg_success_score: number | null
  avg_quality_rating: number | null
  last_execution: string | null
}

async function fetchStats(): Promise<StatsRow[]> {
  const result = await getLearningStats()
  return result.success && "data" in result ? ((result.data as StatsRow[]) ?? []) : []
}

function formatDate(value: string | null) {
  if (!value) return "None yet"
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-background/40 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold text-foreground">{value}</p>
    </div>
  )
}

function ToggleRow({
  id,
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  id: string
  label: string
  description: string
  checked: boolean
  disabled?: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="space-y-0.5">
        <Label htmlFor={id} className="text-sm font-medium">
          {label}
        </Label>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  )
}

function SliderRow({
  id,
  label,
  description,
  value,
  min,
  max,
  step,
  display,
  disabled,
  onChange,
}: {
  id: string
  label: string
  description: string
  value: number
  min: number
  max: number
  step: number
  display: string
  disabled?: boolean
  onChange: (value: number) => void
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor={id} className="text-sm font-medium">
          {label}
        </Label>
        <span className="text-sm tabular-nums text-muted-foreground">{display}</span>
      </div>
      <Slider
        id={id}
        value={[value]}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onValueChange={([next]) => onChange(next)}
      />
      <p className="text-xs text-muted-foreground">{description}</p>
    </div>
  )
}

export function LearningLayerControls() {
  const { toast } = useToast()
  const { settings, isLoading, mutate } = useLearningLayerSettings()
  const { data: stats, mutate: mutateStats } = useSWR(STATS_KEY, fetchStats, { revalidateOnFocus: false })
  const [draft, setDraft] = useState<LearningLayerSettings | null>(null)
  const [tagInput, setTagInput] = useState<string | null>(null)
  const [isSaving, startSaving] = useTransition()
  const [isPruning, startPruning] = useTransition()

  const form = draft ?? settings
  const dirty = draft !== null || tagInput !== null
  const captureDisabled = !form.enabled

  const total = (stats ?? []).reduce((sum, row) => sum + Number(row.total_executions), 0)
  const scored = (stats ?? []).filter((row) => row.avg_success_score !== null)
  const avgScore = scored.length
    ? scored.reduce((sum, row) => sum + Number(row.avg_success_score), 0) / scored.length
    : null
  const lastCaptured = (stats ?? [])
    .map((row) => row.last_execution)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1)

  const update = (patch: Partial<LearningLayerSettings>) => setDraft({ ...form, ...patch })

  const save = () => {
    const next: LearningLayerSettings = {
      ...form,
      defaultTags: tagInput !== null ? tagInput.split(",") : form.defaultTags,
    }

    startSaving(async () => {
      const result = await saveLearningLayerSettings(next)
      if (!result.success || !result.settings) {
        toast({ title: "Could not save", description: result.error, variant: "destructive" })
        return
      }
      await mutate(result.settings, { revalidate: false })
      setDraft(null)
      setTagInput(null)
      toast({ title: "Learning layer updated", description: "New runs will follow these settings." })
    })
  }

  const prune = () => {
    startPruning(async () => {
      const result = await applyLearningRetention()
      if (!result.success) {
        toast({ title: "Retention not applied", description: result.error, variant: "destructive" })
        return
      }
      await mutateStats()
      toast({
        title: "Retention applied",
        description: `${result.deleted} ${result.deleted === 1 ? "entry" : "entries"} older than ${settings.retentionDays} days removed.`,
      })
    })
  }

  return (
    <div className="space-y-6">
      <Card className="border-border bg-card">
        <CardHeader className="gap-1">
          <div className="flex items-center gap-2">
            <Brain className="h-5 w-5 text-primary" aria-hidden="true" />
            <CardTitle className="text-lg">Learning layer</CardTitle>
            <Badge variant={form.enabled ? "default" : "secondary"}>{form.enabled ? "Capturing" : "Paused"}</Badge>
          </div>
          <CardDescription>
            Agent and workflow outputs for your assets, such as research, analysis, reports and recommendations, are
            stored here as searchable memory. Agents can pull similar past runs back in when you enable learning data
            on a run.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Saved runs" value={String(total)} />
            <Stat label="Average success score" value={avgScore === null ? "Not scored" : avgScore.toFixed(2)} />
            <Stat label="Sources" value={String((stats ?? []).length)} />
            <Stat label="Last captured" value={formatDate(lastCaptured ?? null)} />
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-base">What gets saved</CardTitle>
            <CardDescription>Control which runs are added to the learning layer.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <ToggleRow
              id="ll-enabled"
              label="Capture new runs"
              description="Master switch. Turn off to stop saving anything new. Existing entries are kept."
              checked={form.enabled}
              disabled={isLoading}
              onChange={(enabled) => update({ enabled })}
            />
            <ToggleRow
              id="ll-auto"
              label="Save runs automatically"
              description="Skip the per-run Save to Learning Layer toggle on the agents, workflows and asset analysis pages."
              checked={form.autoSave}
              disabled={captureDisabled}
              onChange={(autoSave) => update({ autoSave })}
            />
            <ToggleRow
              id="ll-agents"
              label="Agent runs"
              description="Include output from agents."
              checked={form.captureAgents}
              disabled={captureDisabled}
              onChange={(captureAgents) => update({ captureAgents })}
            />
            <ToggleRow
              id="ll-workflows"
              label="Workflow runs"
              description="Include output from workflows."
              checked={form.captureWorkflows}
              disabled={captureDisabled}
              onChange={(captureWorkflows) => update({ captureWorkflows })}
            />
            <SliderRow
              id="ll-min-score"
              label="Minimum success score"
              description="Scored runs below this are not saved. Runs without a score are always eligible."
              value={form.minSuccessScore}
              min={0}
              max={1}
              step={0.05}
              display={form.minSuccessScore.toFixed(2)}
              disabled={captureDisabled}
              onChange={(minSuccessScore) => update({ minSuccessScore })}
            />
            <div className="space-y-2">
              <Label htmlFor="ll-tags" className="text-sm font-medium">
                Default tags
              </Label>
              <Input
                id="ll-tags"
                placeholder="portfolio-review, q4"
                value={tagInput ?? form.defaultTags.join(", ")}
                disabled={captureDisabled}
                onChange={(event) => setTagInput(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Comma separated. Added to every saved run, up to {LEARNING_LIMITS.maxTags} tags.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-base">How it is retrieved and kept</CardTitle>
            <CardDescription>Defaults used whenever a search does not specify its own limits.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <ToggleRow
              id="ll-cross-agent"
              label="Cross-agent retrieval"
              description="When a run has Use learning layer turned on, add similar saved runs from your other agents and workflows to its prompt. Turn off to stop sharing between them."
              checked={form.crossAgentRetrieval}
              disabled={isLoading}
              onChange={(crossAgentRetrieval) => update({ crossAgentRetrieval })}
            />
            <SliderRow
              id="ll-topk"
              label="Past runs to retrieve"
              description="How many similar saved runs are returned by default."
              value={form.retrievalTopK}
              min={LEARNING_LIMITS.topK.min}
              max={LEARNING_LIMITS.topK.max}
              step={1}
              display={String(form.retrievalTopK)}
              onChange={(retrievalTopK) => update({ retrievalTopK })}
            />
            <SliderRow
              id="ll-threshold"
              label="Similarity threshold"
              description="Higher returns fewer, closer matches. Lower returns more, looser matches."
              value={form.retrievalThreshold}
              min={0}
              max={1}
              step={0.05}
              display={form.retrievalThreshold.toFixed(2)}
              onChange={(retrievalThreshold) => update({ retrievalThreshold })}
            />
            <div className="space-y-2">
              <Label htmlFor="ll-retention" className="text-sm font-medium">
                Retention (days)
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  id="ll-retention"
                  type="number"
                  inputMode="numeric"
                  min={LEARNING_LIMITS.retentionDays.min}
                  max={LEARNING_LIMITS.retentionDays.max}
                  value={form.retentionDays}
                  onChange={(event) => update({ retentionDays: Number(event.target.value) || 0 })}
                  className="max-w-32"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={prune}
                  disabled={isPruning || dirty || settings.retentionDays <= 0}
                >
                  {isPruning ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                  )}
                  Apply now
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                0 keeps everything. Entries are only removed when you choose Apply now, and only after saved settings.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="flex items-center justify-end gap-3">
        {dirty && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setDraft(null)
              setTagInput(null)
            }}
            disabled={isSaving}
          >
            Discard changes
          </Button>
        )}
        <Button type="button" onClick={save} disabled={!dirty || isSaving}>
          {isSaving ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="mr-2 h-4 w-4" aria-hidden="true" />
          )}
          Save settings
        </Button>
      </div>

      <LearningLayerExplorer onChanged={() => mutateStats()} />
    </div>
  )
}
