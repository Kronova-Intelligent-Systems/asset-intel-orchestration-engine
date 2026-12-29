"use client"

import { useEffect, useMemo, useState } from "react"
import { Bluetooth, Droplets, Pause, Play, RotateCcw, SkipForward, Snowflake, Zap } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import {
  SCENARIOS,
  buildTimeline,
  deriveState,
  formatAmount,
  formatClock,
  genuineValue,
  spoofedValue,
  type EventTone,
  type Scenario,
  type ScenarioId,
  type SimState,
  type Timeline,
  type TrustState,
} from "@/lib/iot/scenarios"
import { SampleDataNotice, SectionCard, SectionHeader, SettlementBadge } from "./iot-ui"

const SCENARIO_ICON: Record<ScenarioId, typeof Snowflake> = {
  "cold-chain": Snowflake,
  grid: Zap,
  water: Droplets,
}

const TONE_DOT: Record<EventTone, string> = {
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  bad: "bg-red-500",
  info: "bg-sky-500",
}

const TRUST_LABEL: Record<TrustState, { label: string; className: string }> = {
  nominal: { label: "All devices attested", className: "text-emerald-600 dark:text-emerald-400" },
  "under-attack": { label: "Spoofing detected", className: "text-red-600 dark:text-red-400" },
  rejecting: { label: "Rejecting forged packets", className: "text-amber-600 dark:text-amber-400" },
  quarantined: { label: "Source quarantined", className: "text-emerald-600 dark:text-emerald-400" },
}

const TICK_INTERVAL_MS = 700

function formatValue(scenario: Scenario, value: number): string {
  return `${value.toFixed(scenario.decimals)} ${scenario.unit}`
}

function ScenarioPicker({ value, onChange }: { value: ScenarioId; onChange: (id: ScenarioId) => void }) {
  return (
    <div role="radiogroup" aria-label="Scenario" className="grid gap-3 md:grid-cols-3">
      {SCENARIOS.map((scenario) => {
        const Icon = SCENARIO_ICON[scenario.id]
        const selected = scenario.id === value
        return (
          <button
            key={scenario.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(scenario.id)}
            className={cn(
              "flex items-start gap-3 rounded-xl border bg-card p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50",
            )}
          >
            <span
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                selected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-foreground">{scenario.name}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {scenario.sector} &middot; {scenario.fleet}
              </span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

const CHART = { width: 600, height: 220, left: 48, right: 12, top: 12, bottom: 26 }

function TelemetryChart({
  scenario,
  timeline,
  tick,
}: {
  scenario: Scenario
  timeline: Timeline
  tick: number
}) {
  const range = scenario.peak - scenario.baseline
  const yMin = scenario.baseline - range * 0.15
  const yMax = scenario.peak + range * 0.15
  const innerWidth = CHART.width - CHART.left - CHART.right
  const innerHeight = CHART.height - CHART.top - CHART.bottom

  const x = (k: number) => CHART.left + (k / timeline.endTick) * innerWidth
  const y = (v: number) => CHART.top + (1 - (v - yMin) / (yMax - yMin)) * innerHeight

  const attestedPoints = Array.from({ length: tick + 1 }, (_, k) => `${x(k)},${y(genuineValue(scenario, k))}`).join(" ")

  let spoofPoints: string | null = null
  if (timeline.attackStart !== null && tick >= timeline.attackStart) {
    const last = Math.min(tick, timeline.attackStart + 2)
    spoofPoints = Array.from(
      { length: last - timeline.attackStart + 1 },
      (_, i) => `${x(timeline.attackStart! + i)},${y(spoofedValue(scenario, timeline.attackStart! + i))}`,
    ).join(" ")
  }

  const outageBand =
    timeline.outageStart !== null && timeline.outageEnd !== null && tick >= timeline.outageStart
      ? { from: timeline.outageStart, to: Math.min(tick, timeline.outageEnd) }
      : null

  const labels = [yMax, scenario.limit, yMin]

  return (
    <svg
      viewBox={`0 0 ${CHART.width} ${CHART.height}`}
      className="h-auto w-full"
      role="img"
      aria-label={`${scenario.metric} over time against ${scenario.limitLabel}`}
    >
      <rect
        x={CHART.left}
        y={CHART.top}
        width={innerWidth}
        height={y(scenario.limit) - CHART.top}
        className="fill-red-500/5"
      />
      {outageBand && (
        <rect
          x={x(outageBand.from)}
          y={CHART.top}
          width={Math.max(x(outageBand.to) - x(outageBand.from), 0)}
          height={innerHeight}
          className="fill-sky-500/10"
        />
      )}
      {labels.map((value, index) => (
        <text
          key={index}
          x={CHART.left - 6}
          y={y(value) + 3}
          textAnchor="end"
          className="fill-muted-foreground text-[10px]"
        >
          {value.toFixed(scenario.decimals)}
        </text>
      ))}
      <line
        x1={CHART.left}
        x2={CHART.width - CHART.right}
        y1={y(scenario.limit)}
        y2={y(scenario.limit)}
        className="stroke-amber-500"
        strokeWidth={1}
        strokeDasharray="4 4"
      />
      <line
        x1={CHART.left}
        x2={CHART.width - CHART.right}
        y1={CHART.height - CHART.bottom}
        y2={CHART.height - CHART.bottom}
        className="stroke-border"
      />
      <text x={CHART.left} y={CHART.height - 8} className="fill-muted-foreground text-[10px]">
        {formatClock(0)}
      </text>
      <text x={CHART.width - CHART.right} y={CHART.height - 8} textAnchor="end" className="fill-muted-foreground text-[10px]">
        {formatClock(timeline.endTick)}
      </text>
      <polyline
        points={attestedPoints}
        fill="none"
        className="stroke-primary"
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {spoofPoints && (
        <polyline
          points={spoofPoints}
          fill="none"
          className="stroke-red-500"
          strokeWidth={2}
          strokeDasharray="5 4"
          strokeLinejoin="round"
        />
      )}
      <circle cx={x(tick)} cy={y(genuineValue(scenario, tick))} r={4} className="fill-primary" />
    </svg>
  )
}

function LegendItem({ className, label, dashed = false }: { className: string; label: string; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
      <span
        className={cn("inline-block h-0 w-5 border-t-2", dashed && "border-dashed", className)}
        aria-hidden="true"
      />
      {label}
    </span>
  )
}

function StatusTile({
  label,
  value,
  valueClassName,
  hint,
}: {
  label: string
  value: string
  valueClassName?: string
  hint: string
}) {
  return (
    <SectionCard className="p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("mt-2 text-sm font-semibold text-foreground", valueClassName)}>{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </SectionCard>
  )
}

function ViewComparison({ scenario, state }: { scenario: Scenario; state: SimState }) {
  const rows = [
    {
      title: "Unverified dashboard",
      note: "Trusts whatever arrives",
      value: state.unverified,
      breach: state.unverifiedBreach,
    },
    {
      title: "Attested view",
      note: "Only verified, attested readings",
      value: state.attested,
      breach: state.attestedBreach,
    },
  ]

  return (
    <SectionCard>
      <SectionHeader title="What each view reports" description="Same incident, with and without verification" />
      <dl className="grid gap-px bg-border sm:grid-cols-2">
        {rows.map((row) => (
          <div key={row.title} className="bg-card p-4">
            <dt className="text-xs text-muted-foreground">
              {row.title} &middot; {row.note}
            </dt>
            <dd className="mt-2 flex items-center gap-3">
              <span className="text-xl font-semibold tabular-nums text-foreground">{formatValue(scenario, row.value)}</span>
              <Badge
                variant="outline"
                className={cn(
                  row.breach
                    ? "border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400"
                    : "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
                )}
              >
                {row.breach ? "Breach" : "Nominal"}
              </Badge>
            </dd>
          </div>
        ))}
      </dl>
    </SectionCard>
  )
}

export function IncidentSimulationTab() {
  const [scenarioId, setScenarioId] = useState<ScenarioId>("cold-chain")
  const [attack, setAttack] = useState(true)
  const [outage, setOutage] = useState(true)
  const [tick, setTick] = useState(0)
  const [playing, setPlaying] = useState(false)

  const scenario = SCENARIOS.find((s) => s.id === scenarioId) ?? SCENARIOS[0]
  const timeline = useMemo(() => buildTimeline(scenario, { attack, outage }), [scenario, attack, outage])
  const currentTick = Math.min(tick, timeline.endTick)
  const state = useMemo(() => deriveState(scenario, timeline, currentTick), [scenario, timeline, currentTick])
  const visibleEvents = useMemo(
    () => timeline.events.filter((event) => event.tick <= currentTick).reverse(),
    [timeline, currentTick],
  )
  const finished = currentTick >= timeline.endTick

  useEffect(() => {
    if (!playing) return
    const id = setInterval(() => setTick((t) => t + 1), TICK_INTERVAL_MS)
    return () => clearInterval(id)
  }, [playing])

  useEffect(() => {
    if (finished) setPlaying(false)
  }, [finished])

  const reset = () => {
    setTick(0)
    setPlaying(false)
  }

  const selectScenario = (id: ScenarioId) => {
    setScenarioId(id)
    reset()
  }

  const changeAttack = (value: boolean) => {
    setAttack(value)
    reset()
  }

  const changeOutage = (value: boolean) => {
    setOutage(value)
    reset()
  }

  const togglePlay = () => {
    if (finished) {
      setTick(0)
      setPlaying(true)
      return
    }
    setPlaying((p) => !p)
  }

  const trust = TRUST_LABEL[state.trust]

  return (
    <div className="space-y-6">
      <SampleDataNotice
        reason={null}
        detail="This is a scripted simulation. Readings, alerts and settlements are generated for illustration, not read from real sensors or written to a ledger."
        showPilotLink
      />

      <ScenarioPicker value={scenarioId} onChange={selectScenario} />

      <SectionCard className="p-4">
        <p className="text-sm text-foreground">
          <span className="font-medium">The risk: </span>
          <span className="text-muted-foreground">{scenario.consequence}</span>
        </p>
      </SectionCard>

      <SectionCard>
        <div className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <div className="flex items-center gap-2">
              <Switch id="sim-attack" checked={attack} onCheckedChange={changeAttack} />
              <Label htmlFor="sim-attack" className="text-sm">
                Spoofing attack
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch id="sim-outage" checked={outage} onCheckedChange={changeOutage} />
              <Label htmlFor="sim-outage" className="text-sm">
                Network outage
              </Label>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="mr-2 font-mono text-xs tabular-nums text-muted-foreground" aria-live="off">
              {formatClock(currentTick)}
            </span>
            <Button size="sm" onClick={togglePlay}>
              {playing ? (
                <Pause className="mr-2 h-4 w-4" aria-hidden="true" />
              ) : finished ? (
                <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />
              ) : (
                <Play className="mr-2 h-4 w-4" aria-hidden="true" />
              )}
              {playing ? "Pause" : finished ? "Replay" : currentTick === 0 ? "Run simulation" : "Resume"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setPlaying(false)
                setTick((t) => Math.min(t + 1, timeline.endTick))
              }}
              disabled={finished}
            >
              <SkipForward className="mr-2 h-4 w-4" aria-hidden="true" />
              Step
            </Button>
            <Button size="sm" variant="ghost" onClick={reset} disabled={currentTick === 0}>
              <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />
              Reset
            </Button>
          </div>
        </div>
      </SectionCard>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <SectionCard>
            <SectionHeader title={scenario.metric} description={`${scenario.site} \u00b7 ${scenario.fleet}`} />
            <div className="p-4">
              <TelemetryChart scenario={scenario} timeline={timeline} tick={currentTick} />
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
                <LegendItem className="border-primary" label="Attested readings" />
                <LegendItem className="border-red-500" label="Spoofed readings (rejected)" dashed />
                <LegendItem className="border-amber-500" label={`Limit, ${scenario.limitLabel}`} dashed />
                <LegendItem className="border-sky-500/50" label="Uplink down" />
              </div>
            </div>
          </SectionCard>

          <ViewComparison scenario={scenario} state={state} />

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatusTile
              label="Trust"
              value={trust.label}
              valueClassName={trust.className}
              hint={`${state.rejectedPackets} forged packets rejected`}
            />
            <StatusTile
              label="Uplink"
              value={state.uplinkUp ? "Connected" : "Down"}
              valueClassName={state.uplinkUp ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}
              hint={`${state.signedReadings.toLocaleString("en-US")} readings signed`}
            />
            <StatusTile
              label="Bluetooth mesh"
              value={state.meshRelaying ? "Relaying" : "Idle"}
              valueClassName={state.meshRelaying ? "text-sky-600 dark:text-sky-400" : undefined}
              hint={`${state.relayedReadings.toLocaleString("en-US")} readings relayed`}
            />
            <SectionCard className="p-4">
              <p className="text-xs text-muted-foreground">Settlement</p>
              <div className="mt-2 text-sm font-semibold text-foreground">
                {state.settlement ? <SettlementBadge status={state.settlement} /> : "Not started"}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{formatAmount(scenario)}</p>
            </SectionCard>
          </div>
        </div>

        <div className="space-y-6">
          <SectionCard>
            <SectionHeader
              title="Event log"
              description="Newest first"
              action={
                <Badge variant="outline" className="gap-1.5 font-normal">
                  <Bluetooth className="h-3 w-3" aria-hidden="true" />
                  {visibleEvents.length} events
                </Badge>
              }
            />
            <ol className="max-h-[34rem] divide-y divide-border overflow-y-auto" role="log" aria-label="Simulation events">
              {visibleEvents.length === 0 ? (
                <li className="p-4 text-sm text-muted-foreground">Run the simulation to start the incident.</li>
              ) : (
                visibleEvents.map((event, index) => (
                  <li key={`${event.tick}-${event.kind}-${index}`} className="flex gap-3 p-4">
                    <span
                      className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", TONE_DOT[event.tone])}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">{event.title}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{event.detail}</p>
                      <p className="mt-1 font-mono text-[11px] text-muted-foreground">{formatClock(event.tick)}</p>
                    </div>
                  </li>
                ))
              )}
            </ol>
          </SectionCard>

          <SectionCard className="p-4">
            <p className="text-sm font-medium text-foreground">Settlement parties</p>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Initiator</dt>
                <dd className="text-right text-foreground">{scenario.initiator}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Counterparty</dt>
                <dd className="text-right text-foreground">{scenario.counterparty}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Purpose</dt>
                <dd className="text-right text-foreground">{scenario.settlementLabel}</dd>
              </div>
            </dl>
          </SectionCard>
        </div>
      </div>
    </div>
  )
}
