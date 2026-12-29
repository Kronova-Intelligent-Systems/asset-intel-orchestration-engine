"use client"

import { useEffect, useRef, useState } from "react"
import { CircleCheck, CircleX, FileCheck2, Handshake, PauseCircle, Play, RotateCcw } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"
import {
  SCENARIOS,
  WORK_ORDER_SCENARIOS,
  type DemoKind,
  type DemoResult,
  type EngineId,
  type ScenarioId,
  type WorkOrderScenarioId,
} from "@/lib/aethernet-demo/types"
import { AccessModels } from "./access-models"
import { ArchitectureDiagram } from "./architecture-diagram"
import { EngineSwitch } from "./engine-switch"
import { AgentTrustBadges } from "@/components/trust/agent-trust-badges"
import { NextSteps } from "./next-steps"
import { QuasKvsDifference } from "./quas-kvs-difference"
import { StepCard } from "./step-card"
import { PublicNextSteps, PublicNotice } from "./public-notice"
import { SupabaseNotice } from "./supabase-notice"
import { MEMBER_DEMO_ENDPOINT, PUBLIC_DEMO_ENDPOINT, useDemoRun } from "./use-demo-run"
import { WorkOrderNotes } from "./work-order-notes"

const SCENARIO_ORDER: ScenarioId[] = ["clean", "tamper", "rogue"]
const WORK_ORDER_ORDER: WorkOrderScenarioId[] = ["verified", "violation", "disputed"]

const KINDS: { id: DemoKind; label: string; summary: string }[] = [
  { id: "procurement", label: "Procurement settlement", summary: "Two agents negotiate and pay" },
  { id: "work-order", label: "Regulated work order", summary: "An agent does work, a QA panel signs off" },
]

const OPTIONS: Record<DemoKind, { id: string; label: string; summary: string }[]> = {
  procurement: SCENARIO_ORDER.map((id) => ({ id, ...SCENARIOS[id] })),
  "work-order": WORK_ORDER_ORDER.map((id) => ({ id, ...WORK_ORDER_SCENARIOS[id] })),
}

const DEFAULT_SCENARIO: Record<DemoKind, string> = { procurement: "clean", "work-order": "verified" }

function ResultBanner({ result }: { result: DemoResult }) {
  const settled = result.outcome === "settled"
  const held = result.outcome === "held"
  const workOrder = result.confidence !== undefined
  const title = settled ? "Settled" : held ? "Held for human review" : workOrder ? "Delivery rejected, client refunded" : "Blocked before any funds moved"
  return (
    <Alert variant={settled || held ? "default" : "destructive"} className="border-l-4">
      {settled ? (
        <CircleCheck className="h-4 w-4" aria-hidden="true" />
      ) : held ? (
        <PauseCircle className="h-4 w-4" aria-hidden="true" />
      ) : (
        <CircleX className="h-4 w-4" aria-hidden="true" />
      )}
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="space-y-2">
        <p>{result.headline}</p>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
          <div className="flex justify-between gap-3">
            <dt>Run time</dt>
            <dd className="tabular-nums">{(result.totalMs / 1000).toFixed(1)} s</dd>
          </div>
          {result.confidence !== undefined && (
            <div className="flex justify-between gap-3">
              <dt>Panel confidence (weakest link)</dt>
              <dd className="tabular-nums">{result.confidence}%</dd>
            </div>
          )}
          {result.blockedBy && (
            <div className="flex justify-between gap-3">
              <dt>Stopped by</dt>
              <dd className="text-right">{result.blockedBy}</dd>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <dt>Audit root</dt>
            <dd className="truncate font-mono" title={result.auditRoot}>
              {result.auditRoot.slice(0, 16)}…
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt>Platform ML-DSA attestation</dt>
            <dd>{result.attested ? "Signed" : "Not configured"}</dd>
          </div>
          <div className="flex justify-between gap-3 sm:col-span-2">
            <dt>A2A task</dt>
            <dd className="truncate text-right font-mono" title={result.a2aTaskId ?? result.a2aNote ?? ""}>
              {result.a2aTaskId ?? result.a2aNote ?? "Not recorded"}
            </dd>
          </div>
        </dl>
      </AlertDescription>
    </Alert>
  )
}

export function A2ADemo({ variant = "member" }: { variant?: "member" | "public" }) {
  const isPublic = variant === "public"
  const { steps, result, status, error, run, reset } = useDemoRun(isPublic ? PUBLIC_DEMO_ENDPOINT : MEMBER_DEMO_ENDPOINT)
  const [kind, setKind] = useState<DemoKind>("procurement")
  const [scenario, setScenario] = useState<string>(DEFAULT_SCENARIO.procurement)
  const [engine, setEngine] = useState<EngineId>("standin")
  const running = status === "running"
  const workOrder = kind === "work-order"
  const bottomRef = useRef<HTMLDivElement>(null)

  const changeKind = (next: DemoKind) => {
    if (next === kind) return
    reset()
    setKind(next)
    setScenario(DEFAULT_SCENARIO[next])
  }

  useEffect(() => {
    if (running && steps.length > 0) bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
  }, [running, steps.length])

  return (
    <div className={cn("flex-1 space-y-6 p-4 sm:p-6", isPublic ? "mx-auto w-full max-w-6xl" : "min-h-screen")}>
      <header className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            {workOrder ? <FileCheck2 className="h-5 w-5" aria-hidden="true" /> : <Handshake className="h-5 w-5" aria-hidden="true" />}
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              {workOrder ? "Live regulated work order demo" : "Live A2A settlement demo"}
            </h1>
            <p className="text-sm text-muted-foreground">
              {workOrder
                ? "An agent does HIPAA de-identification work for a client, a signed QA panel checks it against the rule, and escrow follows the result"
                : "Two AI agents negotiate a $2M parts order and settle it over post-quantum sealed messages"}
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-3 lg:items-end">
          <Badge variant="outline" className="w-fit font-normal">
            Live models and post-quantum crypto · {workOrder ? "Ledger modelled" : "QUAS and KVS stand-ins"}
          </Badge>
          <AgentTrustBadges tooltipAlign="end" />
        </div>
      </header>

      <Card>
        <CardContent className="space-y-4 p-4 sm:p-6">
          <div role="radiogroup" aria-label="Demo" className="grid gap-2 sm:grid-cols-2">
            {KINDS.map((option) => {
              const selected = kind === option.id
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={running}
                  onClick={() => changeKind(option.id)}
                  className={cn(
                    "flex items-baseline justify-between gap-3 rounded-md border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
                    selected ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50",
                  )}
                >
                  <span className="text-sm font-semibold text-foreground">{option.label}</span>
                  <span className="text-xs text-muted-foreground">{option.summary}</span>
                </button>
              )
            })}
          </div>

          {!workOrder && !isPublic && <EngineSwitch engine={engine} onEngineChange={setEngine} disabled={running} />}
          <div role="radiogroup" aria-label="Scenario" className="grid gap-3 md:grid-cols-3">
            {OPTIONS[kind].map((option) => {
              const selected = scenario === option.id
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={running}
                  onClick={() => setScenario(option.id)}
                  className={cn(
                    "rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
                    selected ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50",
                  )}
                >
                  <span className="block text-sm font-semibold text-foreground">{option.label}</span>
                  <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{option.summary}</span>
                </button>
              )
            })}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">
              {workOrder
                ? "Northwind Health Plan locks $12,500 to have Cobalt Data Services de-identify claim notes. All patient data is fictional."
                : "Meridian Aerospace buys 2,400 titanium actuator housings from Helix Precision with a $2,000,000 human-set ceiling."}
            </p>
            <Button onClick={() => run(scenario as ScenarioId | WorkOrderScenarioId, engine, kind)} disabled={running} className="shrink-0">
              {running ? (
                <>
                  <Spinner className="mr-2 h-4 w-4" />
                  Agents working
                </>
              ) : status === "idle" ? (
                <>
                  <Play className="mr-2 h-4 w-4" aria-hidden="true" />
                  Run the demo
                </>
              ) : (
                <>
                  <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />
                  Run again
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>

      {error && (
        <Alert variant="destructive" role="alert">
          <AlertTitle>The demo stopped</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {steps.length > 0 && (
        <section aria-label="Live run" className="space-y-4">
          <ol className="space-y-3" aria-live="polite">
            {steps.map((step) => (
              <StepCard key={step.id} step={step} />
            ))}
          </ol>
          {result && <ResultBanner result={result} />}
          <div ref={bottomRef} />
        </section>
      )}

      {workOrder ? <WorkOrderNotes /> : <ArchitectureDiagram steps={steps} running={running} />}

      {isPublic ? <PublicNotice /> : <SupabaseNotice />}

      <QuasKvsDifference />

      <AccessModels />

      {isPublic ? <PublicNextSteps /> : <NextSteps />}
    </div>
  )
}
