import type { SettlementStatus } from "./types"

export type ScenarioId = "cold-chain" | "grid" | "water"

export interface Scenario {
  id: ScenarioId
  name: string
  sector: string
  consequence: string
  site: string
  fleet: string
  sensorCount: number
  metric: string
  unit: string
  decimals: number
  baseline: number
  peak: number
  limit: number
  limitLabel: string
  initiator: string
  counterparty: string
  settlementLabel: string
  amount: number
  currency: string
}

export const SCENARIOS: Scenario[] = [
  {
    id: "cold-chain",
    name: "Grocery cold chain",
    sector: "Food safety",
    consequence:
      "A failing freezer bank is hidden behind forged all-clear readings, so unsafe stock stays on sale and the spoilage claim cannot be proven.",
    site: "12 supermarkets, North region",
    fleet: "48 freezer probes",
    sensorCount: 48,
    metric: "Freezer core temperature",
    unit: "\u00b0C",
    decimals: 1,
    baseline: 2.8,
    peak: 9.6,
    limit: 4,
    limitLabel: "the 4.0 \u00b0C safe limit",
    initiator: "Retailer treasury agent",
    counterparty: "Insurer escrow agent",
    settlementLabel: "Parametric spoilage cover",
    amount: 184500,
    currency: "USDCx",
  },
  {
    id: "grid",
    name: "Electrical grid",
    sector: "Critical infrastructure",
    consequence:
      "An overheating transformer is masked by spoofed telemetry, delaying the load shed that would prevent a cascading outage.",
    site: "Substation N-12 and feeders",
    fleet: "36 transformer and breaker sensors",
    sensorCount: 36,
    metric: "Transformer winding temperature",
    unit: "\u00b0C",
    decimals: 0,
    baseline: 62,
    peak: 118,
    limit: 95,
    limitLabel: "the 95 \u00b0C trip threshold",
    initiator: "Substation operator agent",
    counterparty: "Reserve capacity agent",
    settlementLabel: "Emergency reserve dispatch",
    amount: 62000,
    currency: "USDCx",
  },
  {
    id: "water",
    name: "Municipal water supply",
    sector: "Public health",
    consequence:
      "A contamination event is concealed by replayed clean readings, so treated water keeps flowing to homes while tankers wait for payment approval.",
    site: "Water Treatment 2 and 9 pump stations",
    fleet: "28 turbidity and chlorine probes",
    sensorCount: 28,
    metric: "Turbidity",
    unit: "NTU",
    decimals: 1,
    baseline: 0.3,
    peak: 4.8,
    limit: 1,
    limitLabel: "the 1.0 NTU limit",
    initiator: "Utility operations agent",
    counterparty: "Emergency tanker supplier agent",
    settlementLabel: "Emergency water tanker dispatch",
    amount: 41800,
    currency: "USDCx",
  },
]

export type EventTone = "ok" | "warn" | "bad" | "info"

export type EventKind =
  | "reading"
  | "breach"
  | "attack"
  | "reject"
  | "uplink"
  | "mesh"
  | "kvs"
  | "handshake"
  | "intent"
  | "verify"
  | "finalize"

export interface SimEvent {
  tick: number
  kind: EventKind
  tone: EventTone
  title: string
  detail: string
}

export interface SimOptions {
  attack: boolean
  outage: boolean
}

export interface Timeline {
  events: SimEvent[]
  endTick: number
  crossingTick: number
  attackStart: number | null
  outageStart: number | null
  outageEnd: number | null
  intentTick: number
  queuedTick: number | null
  finalizeTick: number
}

export const SECONDS_PER_TICK = 20

const RAMP_START = 8
const RAMP_END = 20

export function genuineValue(scenario: Scenario, tick: number): number {
  const range = scenario.peak - scenario.baseline
  const ramp = Math.min(1, Math.max(0, (tick - RAMP_START) / (RAMP_END - RAMP_START)))
  const noise = Math.sin(tick * 1.7) * 0.03 * range
  return scenario.baseline + ramp * range + noise
}

export function spoofedValue(scenario: Scenario, tick: number): number {
  const range = scenario.peak - scenario.baseline
  return scenario.baseline + Math.sin(tick * 2.3) * 0.03 * range
}

function findCrossingTick(scenario: Scenario): number {
  for (let k = 0; k <= 60; k += 1) {
    if (genuineValue(scenario, k) > scenario.limit) return k
  }
  return RAMP_END
}

export function formatClock(tick: number): string {
  const total = tick * SECONDS_PER_TICK
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `T+${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
}

export function formatAmount(scenario: Scenario): string {
  return `${scenario.amount.toLocaleString("en-US")} ${scenario.currency}`
}

export function buildTimeline(scenario: Scenario, options: SimOptions): Timeline {
  const events: SimEvent[] = []
  const push = (tick: number, kind: EventKind, tone: EventTone, title: string, detail: string) => {
    events.push({ tick, kind, tone, title, detail })
  }

  push(
    0,
    "reading",
    "ok",
    "Fleet attesting",
    `${scenario.fleet} send ML-DSA signed readings, each bound to its hardware attestation.`,
  )

  const crossingTick = findCrossingTick(scenario)
  push(
    crossingTick,
    "breach",
    "bad",
    `${scenario.metric} above limit`,
    `Attested readings cross ${scenario.limitLabel}.`,
  )
  push(crossingTick + 1, "breach", "warn", "Alert raised", "The alert is raised from verified readings and recorded in KVS.")

  let cursor = crossingTick + 2
  let attackStart: number | null = null
  let outageStart: number | null = null
  let outageEnd: number | null = null
  let queuedTick: number | null = null

  if (options.attack) {
    attackStart = cursor
    push(
      cursor,
      "attack",
      "bad",
      "Adversary injects spoofed readings",
      "Forged packets report every reading as nominal, to hide the incident.",
    )
    push(
      cursor + 1,
      "reject",
      "ok",
      "Spoofed readings rejected",
      "The packets fail ML-DSA verification. An unverified dashboard would have shown all clear.",
    )
    push(
      cursor + 2,
      "reject",
      "ok",
      "Source quarantined",
      "The sender cannot produce a valid hardware attestation, so it is isolated.",
    )
    cursor += 3
  }

  if (options.outage) {
    outageStart = cursor
    push(cursor, "uplink", "warn", "Uplink lost", "Backhaul is down and the site is cut off from the cloud.")
    push(
      cursor + 1,
      "mesh",
      "info",
      "Readings relayed over BLE mesh",
      "Signed readings hop device to device to the nearest field gateway.",
    )
    push(cursor + 2, "kvs", "info", "Held in KVS", "Signed readings are stored locally and survive without an uplink.")
    cursor += 3
  }

  push(
    cursor,
    "handshake",
    "info",
    "Proximity handshake",
    `${scenario.initiator} meets ${scenario.counterparty} over Bluetooth LE.`,
  )
  const intentTick = cursor + 1
  push(
    intentTick,
    "intent",
    "info",
    "Settlement intent signed",
    `Both parties sign ${formatAmount(scenario)} for ${scenario.settlementLabel.toLowerCase()} with ML-DSA.`,
  )
  cursor += 2

  if (options.outage) {
    queuedTick = cursor
    push(cursor, "kvs", "info", "Intent queued in KVS", "Waiting for the uplink. Nothing is lost while offline.")
    cursor += 4
    outageEnd = cursor
    push(cursor, "uplink", "ok", "Uplink restored", "The site is back online.")
    cursor += 1
  }

  push(
    cursor,
    "verify",
    "info",
    "QUAS verifies the intent",
    "Both signatures and device attestations are checked before anything settles.",
  )
  const finalizeTick = cursor + 1
  push(
    finalizeTick,
    "finalize",
    "ok",
    "Settlement finalised on Canton",
    "A receipt is written to KVS as the audit record for both parties.",
  )

  return {
    events,
    endTick: finalizeTick + 2,
    crossingTick,
    attackStart,
    outageStart,
    outageEnd,
    intentTick,
    queuedTick,
    finalizeTick,
  }
}

export type TrustState = "nominal" | "under-attack" | "rejecting" | "quarantined"

export interface SimState {
  attested: number
  unverified: number
  attestedBreach: boolean
  unverifiedBreach: boolean
  uplinkUp: boolean
  meshRelaying: boolean
  trust: TrustState
  settlement: SettlementStatus | null
  signedReadings: number
  rejectedPackets: number
  relayedReadings: number
}

export function deriveState(scenario: Scenario, timeline: Timeline, tick: number): SimState {
  const { attackStart, outageStart, outageEnd } = timeline

  const attested = genuineValue(scenario, tick)
  const spoofing = attackStart !== null && tick >= attackStart
  const unverified = spoofing ? spoofedValue(scenario, tick) : attested

  const uplinkDown = outageStart !== null && outageEnd !== null && tick >= outageStart && tick < outageEnd
  const meshRelaying = uplinkDown && outageStart !== null && tick >= outageStart + 1

  let trust: TrustState = "nominal"
  if (attackStart !== null) {
    if (tick >= attackStart + 2) trust = "quarantined"
    else if (tick >= attackStart + 1) trust = "rejecting"
    else if (tick >= attackStart) trust = "under-attack"
  }

  let settlement: SettlementStatus | null = null
  if (tick >= timeline.finalizeTick) settlement = "finalized"
  else if (timeline.queuedTick !== null && tick >= timeline.queuedTick) settlement = "queued"
  else if (tick >= timeline.intentTick) settlement = "signed"

  const rejectedWindow = attackStart === null ? 0 : Math.min(Math.max(Math.min(tick, attackStart + 2) - attackStart, 0), 2)
  const relayedWindow =
    outageStart === null || outageEnd === null ? 0 : Math.max(Math.min(tick, outageEnd) - outageStart - 1, 0)

  return {
    attested,
    unverified,
    attestedBreach: attested > scenario.limit,
    unverifiedBreach: unverified > scenario.limit,
    uplinkUp: !uplinkDown,
    meshRelaying,
    trust,
    settlement,
    signedReadings: tick * scenario.sensorCount,
    rejectedPackets: rejectedWindow * 12,
    relayedReadings: relayedWindow * scenario.sensorCount,
  }
}
