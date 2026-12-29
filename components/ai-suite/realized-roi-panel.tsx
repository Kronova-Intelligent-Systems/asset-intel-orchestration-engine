"use client"

import useSWR from "swr"
import { Clock, DollarSign, Gauge, Layers, RefreshCw } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { getRealizedRoiSummary, type RealizedRoiBucket } from "@/app/actions/realized-roi-actions"

const usd = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n < 10 ? 2 : 0 }).format(n)

function formatRoi(pct: number | null): string {
  if (pct === null) return "n/a"
  // AI cost is tiny next to human labor, so large percentages read better as a multiple.
  if (pct >= 10_000) return `${Math.round(pct / 100).toLocaleString()}x return`
  return `${pct.toLocaleString()}%`
}

const label = (key: string) => key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase())

const confidenceStyle = {
  measured: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  mixed: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  estimated: "bg-muted text-muted-foreground",
} as const

function BucketList({ title, buckets }: { title: string; buckets: RealizedRoiBucket[] }) {
  const max = Math.max(...buckets.map((b) => Math.abs(b.net_value_usd)), 1)
  return (
    <Card className="enterprise-card">
      <CardHeader>
        <CardTitle className="text-foreground">{title}</CardTitle>
        <CardDescription>Net value after AI and tool cost</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {buckets.map((b) => (
          <div key={b.key} className="space-y-1">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-foreground">
                {label(b.key)} <span className="text-muted-foreground">({b.runs})</span>
              </span>
              <span className="tabular-nums text-foreground">{usd(b.net_value_usd)}</span>
            </div>
            <div className="h-1.5 rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-emerald-500"
                style={{ width: `${Math.max((Math.abs(b.net_value_usd) / max) * 100, 2)}%` }}
              />
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

export function RealizedRoiPanel() {
  const { data, isLoading } = useSWR("realized-roi", getRealizedRoiSummary, { refreshInterval: 60000 })

  if (isLoading) {
    return (
      <div className="flex h-48 items-center justify-center">
        <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (!data || data.runs === 0) {
    return (
      <Card className="enterprise-card">
        <CardHeader>
          <CardTitle className="text-foreground">No realized ROI yet</CardTitle>
          <CardDescription>
            Each finished agent run is recorded here with its real token cost and the human time it replaced. Agents can also
            call the estimate_task_roi tool to quantify any task. Run an agent to see results.
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }

  const stats = [
    { icon: DollarSign, name: "Net value", value: usd(data.net_value_usd), hint: `${usd(data.total_value_usd)} value less ${usd(data.total_cost_usd)} cost` },
    { icon: Gauge, name: "Realized ROI", value: formatRoi(data.roi_pct), hint: "Net value over AI and tool cost" },
    { icon: Clock, name: "Hours saved", value: String(data.hours_saved), hint: "Against the human baseline, after review time" },
    { icon: Layers, name: "Runs", value: String(data.runs), hint: `${data.completed} completed, ${data.failed} failed` },
  ]

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map(({ icon: Icon, name, value, hint }) => (
          <Card key={name} className="enterprise-card">
            <CardContent className="space-y-1 p-5">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Icon className="h-4 w-4" aria-hidden="true" />
                {name}
              </div>
              <p className="text-2xl font-semibold tabular-nums text-foreground">{value}</p>
              <p className="text-xs text-muted-foreground">{hint}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="enterprise-card">
        <CardContent className="flex flex-wrap items-center gap-2 p-4 text-sm text-muted-foreground">
          <span>How much of this is measured:</span>
          {(["measured", "mixed", "estimated"] as const).map((level) => (
            <Badge key={level} variant="secondary" className={confidenceStyle[level]}>
              {data.confidence_counts[level]} {level}
            </Badge>
          ))}
          <span className="basis-full text-xs">
            Cost comes from real token counts. Value uses a human baseline time and hourly rate, which are platform defaults
            unless set, so treat estimated runs as a ranking, not an audited figure. Last 90 days.
          </span>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <BucketList title="By task type" buckets={data.by_task_type} />
        <BucketList title="By source" buckets={data.by_subject_type} />
      </div>

      <Card className="enterprise-card">
        <CardHeader>
          <CardTitle className="text-foreground">Recent runs</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {data.recent.map((e) => (
            <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/50 px-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="truncate text-foreground">{e.subject_name ?? label(e.subject_type)}</p>
                <p className="text-xs text-muted-foreground">
                  {label(e.task_type)} · {e.model_id ?? "model unknown"} · {new Date(e.created_at).toLocaleDateString()}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="secondary" className={confidenceStyle[e.confidence]}>
                  {e.confidence}
                </Badge>
                <span className="tabular-nums text-foreground">{usd(e.net_value_usd)}</span>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
