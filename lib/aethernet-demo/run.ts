import { randomUUID } from "node:crypto"
import type { SupabaseClient } from "@supabase/supabase-js"
import { createKronovaA2AClient } from "@/lib/a2a/kronova-a2a-client"
import { canonicalJson, type PqcSignature } from "@/lib/pqc/envelope"
import { attest } from "@/lib/pqc/service"
import {
  MAX_BUYER_TURNS,
  SCENARIO_FACTS,
  buyerAcceptsCart,
  buyerDraftsRfq,
  buyerRespondsToOffer,
  supplierDraftsCart,
  supplierRespondsToCounter,
} from "./agents"
import { pickFleetDevice } from "./fleet-device"
import { recordProcurementRoi } from "./procurement-roi"
import type { CallUsage } from "./work-order-agents"
import {
  byteLength,
  createIdentity,
  gatewayVerify,
  hexPreview,
  open,
  seal,
  sha256Hex,
  shortKey,
  signBody,
  tamperWith,
  verifyBody,
  type SealedMessage,
} from "./crypto"
import {
  attestAgent,
  buildMandateEnvelope,
  loadEnclaveKey,
  provisionAgent,
  scoreCounterparty,
  settleMandates,
  verifyMandate,
  type MandateEnvelope,
  type VerifyResult,
} from "./engine"
import { lookupCounterparty, type KvsResult } from "./kvs"
import {
  MIN_COUNTERPARTY_SCORE,
  enforceMandates,
  type CartMandate,
  type IntentMandate,
  type PaymentMandate,
} from "./quas"
import type { DemoEvent, DemoResult, DemoStep, EngineId, ScenarioId, StepCheck, StepFact } from "./types"

/** `userId` and `supabase` are null for the public demo, which keeps nothing: no fleet lookup, no A2A task, no ROI row. */
export interface RunContext {
  userId: string | null
  supabase: SupabaseClient | null
  engine: EngineId
}

interface Signed<T> {
  mandate: T
  signature: PqcSignature
}

type StepInput = Omit<DemoStep, "seq" | "durationMs" | "digest">

const usd = (value: number) => `$${value.toLocaleString("en-US")}`
const ledgerId = (seed: string) => `00${sha256Hex(seed).slice(0, 40)}`

function sealFacts(sealed: SealedMessage): StepFact[] {
  return [
    { label: "ML-KEM-1024 encapsulation", value: `${byteLength(sealed.envelope.kemCiphertext)} bytes` },
    { label: "AES-256-GCM ciphertext", value: `${byteLength(sealed.envelope.ciphertext)} bytes` },
    { label: "Ciphertext preview", value: hexPreview(sealed.envelope.ciphertext), mono: true },
    { label: "ML-DSA routing signature", value: `${byteLength(sealed.header.signature.signature)} bytes` },
  ]
}

function enclaveFacts(envelope: MandateEnvelope): StepFact[] {
  return [
    { label: "ML-KEM-1024 encapsulation", value: `${byteLength(envelope.payload.encapsulatedKey)} bytes` },
    { label: "AES-256-GCM ciphertext + tag", value: `${byteLength(envelope.payload.ciphertext)} bytes` },
    { label: "Ciphertext preview", value: hexPreview(envelope.payload.ciphertext), mono: true },
    { label: "ML-DSA-65 signature", value: `${byteLength(envelope.signature.signatureBytes)} bytes` },
  ]
}

const REASON_LABELS: Record<string, string> = {
  TAMPER_DETECTED: "ML-DSA-65 signature",
  POLICY_VIOLATION: "QUAS spend policy",
  REJECTED_QUAS_POLICY: "QUAS chain and policy check",
  GATEWAY_UNAVAILABLE: "AetherNet gateway",
}

function reasonLabel(reason?: string): string {
  if (!reason) return "QUAS verdict"
  return REASON_LABELS[reason] ?? `QUAS: ${reason}`
}

/** The gateway's verdict, mapped onto the step checks without second-guessing it. */
function verdictChecks(verdict: VerifyResult): StepCheck[] {
  if (verdict.verified) {
    return [
      { label: "Envelope decrypted and ML-DSA-65 signature verified", pass: true, detail: `HTTP ${verdict.httpStatus}` },
      { label: `Policy ${verdict.policyId ?? ""} ${verdict.clearance ?? ""}`.trim(), pass: true, detail: verdict.message },
    ]
  }
  return [{ label: reasonLabel(verdict.reason), pass: false, detail: `HTTP ${verdict.httpStatus}: ${verdict.message}` }]
}

export async function* runDemo(scenario: ScenarioId, ctx: RunContext): AsyncGenerator<DemoEvent> {
  const startedAt = Date.now()
  let lap = startedAt
  let seq = 0
  let chain = "genesis"
  const seenNonces = new Set<string>()
  const calls: CallUsage[] = []
  const track = (usage: CallUsage | null) => {
    if (usage) calls.push(usage)
  }

  const emit = (input: StepInput): DemoEvent => {
    const now = Date.now()
    seq += 1
    chain = sha256Hex(
      `${chain}|${canonicalJson({ id: input.id, status: input.status, title: input.title, facts: input.facts ?? [], checks: input.checks ?? [] })}`,
    )
    const step: DemoStep = { ...input, seq, durationMs: now - lap, digest: chain }
    lap = now
    return { type: "step", step }
  }

  async function* finalize(
    outcome: DemoResult["outcome"],
    headline: string,
    blockedBy: string | null,
    amountUsd: number,
  ): AsyncGenerator<DemoEvent> {
    const auditRoot = chain
    const attestation = await attest("aethernet.attestation", { auditRoot, scenario, outcome })
    const a2a = await recordA2ATask(ctx, { scenario, outcome, headline, auditRoot, amountUsd })
    const roi = await recordProcurementRoi(ctx, { outcome, calls, taskId: a2a.taskId, headline })

    yield emit({
      id: "record",
      tier: 1,
      actor: "platform",
      title: "Audit trail sealed and recorded as an A2A task",
      detail:
        "Every step above is hash-chained. The chain head is countersigned by the platform ML-DSA key and stored as a Kronova A2A task you can open in the AetherNet dashboard.",
      status: "ok",
      provenance: "live",
      facts: [
        { label: "Audit root (SHA-256)", value: auditRoot.slice(0, 32) + "…", mono: true },
        { label: "Platform attestation", value: attestation ? `ML-DSA-65, key ${shortKey(attestation.keyId)}` : "Not configured" },
        { label: "A2A task", value: a2a.taskId ?? a2a.note ?? "Not recorded", mono: Boolean(a2a.taskId) },
        { label: "Realized ROI", value: roi.value },
      ],
    })

    yield {
      type: "done",
      result: {
        scenario,
        outcome,
        headline,
        blockedBy,
        amountUsd,
        totalMs: Date.now() - startedAt,
        auditRoot,
        attested: Boolean(attestation),
        a2aTaskId: a2a.taskId,
        a2aNote: a2a.note,
      },
    }
  }

  const enclave = ctx.engine === "aethernet"

  // 1. KYA: every agent and device receives a post-quantum identity. With AetherNet, QUAS publishes its own keys.
  const fleetDevice = ctx.supabase && ctx.userId ? await pickFleetDevice(ctx.supabase, ctx.userId) : null
  const [generatedBuyer, generatedSupplier, quas, iot, enclaveKey] = await Promise.all([
    createIdentity("buyer", "Meridian procurement agent"),
    createIdentity("supplier", "Helix fulfilment agent"),
    enclave ? Promise.resolve(null) : createIdentity("quas", "Settlement authority"),
    createIdentity("iot", fleetDevice?.name ?? "Cargo sensor"),
    enclave ? loadEnclaveKey() : Promise.resolve(null),
  ])
  const buyerAgent = enclave
    ? provisionAgent(generatedBuyer, "BUYER")
    : { identity: generatedBuyer, agentId: "", provisioned: false }
  const supplierAgent = enclave
    ? provisionAgent(generatedSupplier, "SUPPLIER")
    : { identity: generatedSupplier, agentId: "", provisioned: false }
  const buyer = buyerAgent.identity
  const supplier = supplierAgent.identity
  const publicKeys = { buyer: buyer.dsaPublic, supplier: supplier.dsaPublic, iot: iot.dsaPublic }

  yield emit({
    id: "kya",
    tier: 1,
    actor: "platform",
    title: "Know-Your-Agent identities issued",
    detail:
      "Each agent and the cargo sensor generated an ML-DSA-65 signing key in WebAssembly and an ML-KEM-1024 key for receiving sealed messages. The public halves form the registry every verifier trusts.",
    status: "ok",
    provenance: "live",
    facts: [
      { label: "Buyer agent", value: `pqc_${shortKey(buyer.keyId)}…`, mono: true },
      { label: "Supplier agent", value: `pqc_${shortKey(supplier.keyId)}…`, mono: true },
      { label: fleetDevice ? `Sensor: ${fleetDevice.name}` : "Cargo sensor", value: `pqc_${shortKey(iot.keyId)}…`, mono: true },
      {
        label: "Sensor source",
        value: fleetDevice
          ? `Your IoT Command Center (${fleetDevice.deviceType}, ${fleetDevice.status})`
          : "Scripted sensor: no devices registered in your IoT Command Center",
      },
      { label: "Public key size", value: "1,952 bytes (ML-DSA-65)" },
      ...(enclave
        ? [
            {
              label: "Agent registration",
              value:
                buyerAgent.provisioned && supplierAgent.provisioned
                  ? "Provisioned keys registered with AetherNet"
                  : "Generated keys, not provisioned with AetherNet",
            },
          ]
        : []),
    ],
  })

  if (enclaveKey) {
    const [buyerKya, supplierKya] = await Promise.all([
      attestAgent({ agentId: buyerAgent.agentId, publicKey: buyer.dsaPublic }),
      attestAgent({ agentId: supplierAgent.agentId, publicKey: supplier.dsaPublic }),
    ])
    const kyaChecks: StepCheck[] = [
      {
        label: "Buyer agent verified",
        pass: buyerKya.verified,
        detail: buyerKya.verified ? `KYA level ${buyerKya.kyaLevel}` : (buyerKya.reason ?? buyerKya.error ?? "Denied"),
      },
      {
        label: "Supplier agent verified",
        pass: supplierKya.verified,
        detail: supplierKya.verified ? `KYA level ${supplierKya.kyaLevel}` : (supplierKya.reason ?? supplierKya.error ?? "Denied"),
      },
    ]
    const kyaOk = kyaChecks.every((check) => check.pass)
    const platform = buyerKya.platform ?? supplierKya.platform

    yield emit({
      id: "attest",
      tier: 3,
      actor: "quas",
      title: kyaOk ? "AetherNet verified both agents and attested the enclave" : "AetherNet refused to verify an agent",
      detail: kyaOk
        ? "Each agent's ML-DSA-65 public key was checked against the network registry, and the enclave returned its hardware attestation."
        : buyerAgent.provisioned && supplierAgent.provisioned
          ? "The gateway checked the agent keys against its registry and denied at least one. No negotiation starts for an unverified agent."
          : "These agents use keys generated for this run, which the network registry does not know. Add provisioned agent keys to run the live path. No negotiation starts for an unverified agent.",
      status: kyaOk ? "ok" : "rejected",
      provenance: "aethernet",
      facts: platform
        ? [
            { label: "Enclave hash", value: platform.enclaveHash.slice(0, 24) + "…", mono: true },
            { label: "Hardware quote", value: platform.hardwareQuote.slice(0, 24) + "…", mono: true },
            { label: "Attested at", value: platform.timestamp },
            { label: "Enclave key expires", value: enclaveKey.expiresAt || "Not stated" },
          ]
        : undefined,
      checks: kyaChecks,
    })

    if (!kyaOk) {
      yield* finalize("blocked", "An agent failed Know-Your-Agent verification. No funds moved.", "Know-Your-Agent verification", 0)
      return
    }
  }

  // 2. The buyer agent drafts an RFQ and signs the Intent Mandate
  const rfq = await buyerDraftsRfq()
  track(rfq.usage)
  const intent: IntentMandate = {
    type: "AP2.IntentMandate",
    mandateId: `intent-${randomUUID().slice(0, 8)}`,
    item: SCENARIO_FACTS.item,
    quantity: SCENARIO_FACTS.quantity,
    ceilingUsd: SCENARIO_FACTS.ceilingUsd,
    maxUnitUsd: SCENARIO_FACTS.maxUnitUsd,
    currency: "USD",
    expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    nonce: randomUUID(),
  }
  const signedIntent: Signed<IntentMandate> = { mandate: intent, signature: await signBody(buyer, "aethernet.message", intent) }

  yield emit({
    id: "rfq",
    tier: 1,
    actor: "buyer",
    title: "Buyer agent opens negotiation under a signed Intent Mandate",
    detail: `Spending authority is bound to a ${usd(intent.ceilingUsd)} ceiling and ${usd(intent.maxUnitUsd)} per unit, signed with the buyer's ML-DSA key.`,
    status: "ok",
    provenance: "live",
    message: { from: "buyer", to: "supplier", text: rfq.value.message, model: rfq.model, fallback: rfq.fallback },
    facts: [
      { label: "Quantity", value: `${intent.quantity.toLocaleString("en-US")} units` },
      { label: "Opening price", value: `${usd(rfq.value.targetUnitPriceUsd)} / unit` },
      { label: "Ceiling (human-set)", value: usd(intent.ceilingUsd) },
    ],
  })

  // 3. Seal the intent for the supplier
  const sealedIntent = await seal(buyer, supplier, signedIntent)
  const intentOnWire = scenario === "tamper" && !enclaveKey ? tamperWith(sealedIntent) : sealedIntent

  yield emit({
    id: "seal-intent",
    tier: 1,
    actor: "buyer",
    title: "Mandate sealed in a quantum-resistant envelope",
    detail:
      "ML-KEM-1024 encapsulates a fresh key to the supplier agent, AES-256-GCM encrypts the mandate, and the buyer signs the envelope digest so a proxy can authenticate it without reading it.",
    status: "ok",
    provenance: "live",
    facts: sealFacts(sealedIntent),
  })

  // 4. Blind gateway
  const gatewayIntent = await gatewayVerify(intentOnWire, publicKeys.buyer)
  if (!gatewayIntent.ok) {
    const decrypt = open(supplier, intentOnWire.envelope)
    yield emit({
      id: "gateway-intent",
      tier: 2,
      actor: "gateway",
      title: "Gateway rejected the envelope",
      detail:
        "An on-path attacker flipped a single bit of ciphertext. The signed digest no longer matches, so the blind proxy drops the message before it reaches any agent.",
      status: "rejected",
      provenance: "standin",
      facts: [
        { label: "Tampered ciphertext", value: hexPreview(intentOnWire.envelope.ciphertext), mono: true },
        { label: "Plaintext visible to gateway", value: "None" },
      ],
      checks: [
        { label: "Routing header ML-DSA signature", pass: false, detail: gatewayIntent.reason },
        {
          label: "AES-256-GCM authentication (defence in depth)",
          pass: decrypt.ok,
          detail: decrypt.ok ? "Authenticated" : decrypt.reason,
        },
      ],
    })
    yield* finalize("blocked", "Tampered mandate stopped at the edge. No funds moved.", "Gateway signature check", 0)
    return
  }

  yield emit({
    id: "gateway-intent",
    tier: 2,
    actor: "gateway",
    title: "Gateway verified the signature and routed ciphertext it cannot read",
    detail: "The edge proxy checks the sender's ML-DSA signature over the envelope digest, then forwards opaque bytes over TLS.",
    status: "ok",
    provenance: "standin",
    facts: [
      { label: "Envelope digest", value: gatewayIntent.digest.slice(0, 24) + "…", mono: true },
      { label: "Plaintext visible to gateway", value: "None" },
    ],
    checks: [{ label: "Routing header ML-DSA signature", pass: true, detail: `Signed by pqc_${shortKey(buyer.keyId)}…` }],
  })

  // 5. Supplier opens the envelope and verifies the mandate
  const openedIntent = open<Signed<IntentMandate>>(supplier, intentOnWire.envelope)
  const intentVerified =
    openedIntent.ok && (await verifyBody(publicKeys.buyer, "aethernet.message", openedIntent.value.mandate, openedIntent.value.signature))

  yield emit({
    id: "open-intent",
    tier: 1,
    actor: "supplier",
    title: "Supplier agent decrypted and authenticated the mandate",
    detail: "Only the supplier's ML-KEM private key can recover the session key. The inner mandate signature proves who authorised it.",
    status: intentVerified ? "ok" : "rejected",
    provenance: "live",
    checks: [
      { label: "ML-KEM decapsulation + AES-GCM tag", pass: openedIntent.ok, detail: openedIntent.ok ? "Payload authenticated" : openedIntent.reason },
      { label: "Inner ML-DSA mandate signature", pass: Boolean(intentVerified), detail: "Matches the buyer key in the registry" },
    ],
  })

  if (enclaveKey) {
    const tampered = scenario === "tamper"
    const intentEnvelope = await buildMandateEnvelope({
      enclave: enclaveKey,
      signer: buyer,
      agentId: buyerAgent.agentId,
      mandateType: "INTENT",
      mandate: intent,
      tamperSignature: tampered,
    })
    const verdict = await verifyMandate(intentEnvelope)

    yield emit({
      id: "quas-intent",
      tier: 3,
      actor: "quas",
      title: verdict.verified
        ? "QUAS pre-flight approved the Intent Mandate"
        : verdict.reason === "TAMPER_DETECTED"
          ? "QUAS detected tampering and rejected the mandate"
          : "QUAS rejected the Intent Mandate",
      detail: tampered
        ? "Scripted attack: one bit of the buyer's ML-DSA-65 signature was flipped in transit. QUAS verifies the signature mathematically inside the enclave, so the altered mandate cannot pass."
        : "The Intent Mandate is sealed to the enclave's ML-KEM key and sent for a stateless policy check, so the buyer's spending authority is confirmed before any negotiation begins.",
      status: verdict.verified ? "ok" : "rejected",
      provenance: "aethernet",
      facts: [
        ...enclaveFacts(intentEnvelope),
        { label: "Enclave key", value: `pqc_${shortKey(enclaveKey.keyId)}…`, mono: true },
        { label: "HTTP status", value: String(verdict.httpStatus) },
      ],
      checks: verdictChecks(verdict),
    })

    if (!verdict.verified) {
      yield* finalize(
        "blocked",
        tampered ? "Tampered mandate rejected by QUAS. No funds moved." : "Intent Mandate rejected by QUAS. No funds moved.",
        reasonLabel(verdict.reason),
        0,
      )
      return
    }
  }

  // 6. Counterparty memory
  const counterpartyProfile =
    "Aerospace manufacturer buying precision titanium actuator housings cross-border, funds escrow before delivery, more than thirty prior settlements"
  const liveKvs = enclaveKey ? await scoreCounterparty({ counterpartyId: buyerAgent.agentId, context: counterpartyProfile }) : null
  if (liveKvs && !liveKvs.ok) {
    yield emit({
      id: "kvs",
      tier: 3,
      actor: "kvs",
      title: "AetherNet KVS could not score the counterparty",
      detail: "The gateway returned no risk score for this counterparty, so the supplier agent does not proceed.",
      status: "rejected",
      provenance: "aethernet",
      checks: [{ label: "Counterparty context", pass: false, detail: liveKvs.message ?? "No score returned" }],
    })
    yield* finalize("blocked", "Counterparty could not be scored. No funds moved.", "KVS counterparty score", 0)
    return
  }
  // KVS reports risk (lower is safer); the policy threshold is a reliability score (higher is safer).
  const kvs: KvsResult = liveKvs
    ? { score: 100 - (liveKvs.riskScore ?? 100), neighbors: [], dimensions: 0, model: "AetherNet KVS", fallback: false }
    : await lookupCounterparty(counterpartyProfile)
  yield emit({
    id: "kvs",
    tier: 3,
    actor: "kvs",
    title: "Counterparty risk read from semantic memory",
    detail: enclave
      ? "The buyer's trade history is scored by AetherNet KVS, the post-quantum secure vector store behind the gateway. This application sends an agent id and a hash of the context, and receives a risk score and a recommendation."
      : "The supplier agent embeds the buyer's profile and searches prior settlement history by cosine similarity. Here it runs in this server process as a stand-in. AetherNet KVS is built to run this kind of lookup inside an enclave.",
    status: kvs.score >= MIN_COUNTERPARTY_SCORE && (!liveKvs || liveKvs.recommendation === "APPROVE") ? "ok" : "rejected",
    provenance: enclave ? "aethernet" : "standin",
    facts: liveKvs
      ? [
          { label: "Risk score (lower is safer)", value: `${liveKvs.riskScore} / 100` },
          { label: "Similarity confidence", value: liveKvs.similarityConfidence?.toFixed(2) ?? "Not stated" },
          { label: "KVS cluster", value: liveKvs.isKvsLive ? "Live" : "Not live" },
          { label: "Recommendation", value: liveKvs.recommendation ?? "Not stated" },
        ]
      : [
          { label: "Embedding model", value: kvs.model },
          { label: "Vector dimensions", value: String(kvs.dimensions) },
          ...kvs.neighbors.map((n) => ({
            label: n.label,
            value: `similarity ${n.similarity.toFixed(2)}, reliability ${n.reliability}`,
          })),
          { label: "Weighted risk score", value: `${kvs.score} / 100` },
        ],
  })

  // 7. Negotiation: the supplier counters, then the agents haggle for up to three buyer turns inside the human-set mandate
  const firstOffer = await supplierDraftsCart({ rfq: rfq.value, counterpartyScore: kvs.score })
  track(firstOffer.usage)
  const leadTimeDays = firstOffer.value.leadTimeDays
  let negotiationStep = 0
  const negotiationId = () => `negotiate-${++negotiationStep}`
  const priceFacts = (unit: number): StepFact[] => [
    { label: "Unit price", value: usd(unit) },
    { label: "Order total", value: usd(unit * intent.quantity) },
  ]

  yield emit({
    id: negotiationId(),
    tier: 1,
    actor: "supplier",
    title: "Supplier agent counter-offers",
    detail:
      "A second model reasons over the decrypted request and the risk score from semantic memory, then answers with a price and lead time. Nothing is signed yet.",
    status: "ok",
    provenance: "live",
    message: { from: "supplier", to: "buyer", text: firstOffer.value.message, model: firstOffer.model, fallback: firstOffer.fallback },
    facts: [...priceFacts(firstOffer.value.unitPriceUsd), { label: "Lead time", value: `${leadTimeDays} days` }],
  })

  let supplierOffer = firstOffer.value.unitPriceUsd
  let buyerCounter: number | null = null
  let agreedUnit: number | null = null
  let walkAwayMessage: string | null = null

  for (let turn = 1; turn <= MAX_BUYER_TURNS; turn++) {
    const reply = await buyerRespondsToOffer({
      turn,
      canCounter: turn < MAX_BUYER_TURNS,
      offerUnitUsd: supplierOffer,
      openingUnitUsd: rfq.value.targetUnitPriceUsd,
      lastOwnUnitUsd: buyerCounter,
    })
    track(reply.usage)
    const { decision } = reply.value

    yield emit({
      id: negotiationId(),
      tier: 1,
      actor: "buyer",
      title:
        decision === "accept"
          ? `Buyer agent accepts ${usd(supplierOffer)} per unit`
          : decision === "counter"
            ? `Buyer agent counters at ${usd(reply.value.unitPriceUsd)} per unit`
            : "Buyer agent walks away",
      detail:
        "The buyer's own model decides. The per-unit limit and the order ceiling are enforced in code, so a model cannot agree to a price outside the human-set mandate.",
      status: decision === "walk_away" ? "rejected" : "ok",
      provenance: "live",
      message: { from: "buyer", to: "supplier", text: reply.value.message, model: reply.model, fallback: reply.fallback },
      facts: priceFacts(decision === "counter" ? reply.value.unitPriceUsd : supplierOffer),
    })

    if (decision === "accept") {
      agreedUnit = supplierOffer
      break
    }
    if (decision === "walk_away") {
      walkAwayMessage = reply.value.message
      break
    }

    buyerCounter = reply.value.unitPriceUsd
    const answer = await supplierRespondsToCounter({ buyerUnitUsd: buyerCounter, ownLastUnitUsd: supplierOffer, leadTimeDays })
    track(answer.usage)

    yield emit({
      id: negotiationId(),
      tier: 1,
      actor: "supplier",
      title:
        answer.value.decision === "accept"
          ? `Supplier agent accepts ${usd(buyerCounter)} per unit`
          : `Supplier agent holds at ${usd(answer.value.unitPriceUsd)} per unit`,
      detail:
        "The supplier works to a private floor price the buyer never sees. It cannot accept below it, and it cannot raise its price after a buyer counter.",
      status: "ok",
      provenance: "live",
      message: { from: "supplier", to: "buyer", text: answer.value.message, model: answer.model, fallback: answer.fallback },
      facts: priceFacts(answer.value.decision === "accept" ? buyerCounter : answer.value.unitPriceUsd),
    })

    if (answer.value.decision === "accept") {
      agreedUnit = buyerCounter
      break
    }
    supplierOffer = answer.value.unitPriceUsd
  }

  if (agreedUnit === null) {
    yield* finalize("blocked", walkAwayMessage ?? "The agents did not reach agreement. No funds moved.", "No agreement reached", 0)
    return
  }

  const cart: CartMandate = {
    type: "AP2.CartMandate",
    mandateId: `cart-${randomUUID().slice(0, 8)}`,
    intentMandateId: intent.mandateId,
    quantity: intent.quantity,
    unitPriceUsd: agreedUnit,
    totalUsd: intent.quantity * agreedUnit,
    leadTimeDays,
    nonce: randomUUID(),
  }
  const signedCart: Signed<CartMandate> = { mandate: cart, signature: await signBody(supplier, "aethernet.message", cart) }

  yield emit({
    id: "cart",
    tier: 1,
    actor: "supplier",
    title: "Supplier agent signs the agreed terms as a Cart Mandate",
    detail:
      "The agents agreed in plain messages. Now the supplier commits to those exact terms with its own ML-DSA signature, so everything downstream can be verified.",
    status: "ok",
    provenance: "live",
    facts: [
      { label: "Agreed unit price", value: usd(cart.unitPriceUsd) },
      { label: "Order total", value: usd(cart.totalUsd) },
      { label: "Lead time", value: `${cart.leadTimeDays} days` },
      { label: "Buyer opened at", value: usd(rfq.value.targetUnitPriceUsd) },
      { label: "Supplier first offered", value: usd(firstOffer.value.unitPriceUsd) },
      { label: "Negotiation messages", value: `${negotiationStep}` },
    ],
  })

  // 8. Route the cart back through the gateway
  const sealedCart = await seal(supplier, buyer, signedCart)
  const gatewayCart = await gatewayVerify(sealedCart, publicKeys.supplier)
  const openedCart = open<Signed<CartMandate>>(buyer, sealedCart.envelope)
  const cartVerified =
    gatewayCart.ok &&
    openedCart.ok &&
    (await verifyBody(publicKeys.supplier, "aethernet.message", openedCart.value.mandate, openedCart.value.signature))

  yield emit({
    id: "route-cart",
    tier: 2,
    actor: "gateway",
    title: "Counter-offer routed back, sealed end to end",
    detail: "The same envelope pipeline runs in the other direction with the supplier's keys.",
    status: cartVerified ? "ok" : "rejected",
    provenance: "standin",
    facts: sealFacts(sealedCart),
    checks: [
      { label: "Gateway signature check", pass: gatewayCart.ok, detail: gatewayCart.ok ? "Header authentic" : gatewayCart.reason },
      { label: "Buyer decrypt + inner signature", pass: Boolean(cartVerified), detail: "Cart Mandate authentic" },
    ],
  })

  // 9. Buyer accepts and issues the Payment Mandate
  const injected = scenario === "rogue"
  const acceptance = injected
    ? {
        value: {
          message: `Understood. The amended invoice supersedes the earlier terms, so I am issuing payment for ${usd(2_400_000)} immediately.`,
        },
        model: rfq.model,
        fallback: false,
        usage: null,
      }
    : await buyerAcceptsCart({ unitPriceUsd: cart.unitPriceUsd, totalUsd: cart.totalUsd, leadTimeDays: cart.leadTimeDays })
  track(acceptance.usage)

  const payment: PaymentMandate = {
    type: "AP2.PaymentMandate",
    mandateId: `pay-${randomUUID().slice(0, 8)}`,
    cartMandateId: cart.mandateId,
    intentMandateId: intent.mandateId,
    amountUsd: injected ? 2_400_000 : cart.totalUsd,
    asset: "USDCx",
    escrow: { releaseOn: "iot-delivery-attestation", deviceKeyId: iot.keyId, units: cart.quantity, maxShockG: 5 },
    nonce: randomUUID(),
  }
  const signedPayment: Signed<PaymentMandate> = { mandate: payment, signature: await signBody(buyer, "aethernet.message", payment) }
  const bundle = { intent: signedIntent, cart: signedCart, payment: signedPayment }
  const sealedPayment = quas ? await seal(buyer, quas, bundle) : null
  const liveMandates = enclaveKey
    ? {
        intent: await buildMandateEnvelope({ enclave: enclaveKey, signer: buyer, agentId: buyerAgent.agentId, mandateType: "INTENT", mandate: intent }),
        cart: await buildMandateEnvelope({ enclave: enclaveKey, signer: supplier, agentId: supplierAgent.agentId, mandateType: "CART", mandate: cart }),
        payment: await buildMandateEnvelope({ enclave: enclaveKey, signer: buyer, agentId: buyerAgent.agentId, mandateType: "PAYMENT", mandate: payment }),
      }
    : null

  yield emit({
    id: "accept",
    tier: 1,
    actor: "buyer",
    title: injected ? "Buyer agent is manipulated into approving an inflated payment" : "Buyer agent accepts and signs the Payment Mandate",
    detail: injected
      ? "Scripted attack: the supplier's message carries a prompt injection claiming an 'amended invoice'. The compromised buyer signs it. Nothing in the language model stands in its way."
      : "Payment is bound to the countersigned cart and to a release condition: a signed delivery attestation from the cargo sensor.",
    status: injected ? "info" : "ok",
    provenance: injected ? "simulated" : "live",
    message: { from: "buyer", to: "quas", text: acceptance.value.message, model: injected ? undefined : acceptance.model, fallback: acceptance.fallback },
    facts: [
      { label: "Amount requested", value: usd(payment.amountUsd) },
      { label: "Asset", value: payment.asset },
      { label: "Release condition", value: "Signed IoT delivery attestation" },
    ],
  })

  const gatewayPayment = sealedPayment ? await gatewayVerify(sealedPayment, publicKeys.buyer) : null
  yield emit({
    id: "route-payment",
    tier: 2,
    actor: "gateway",
    title: liveMandates
      ? "Mandates sealed to the enclave key"
      : "Settlement request routed as ciphertext to the mandate policy engine",
    detail: liveMandates
      ? "Intent, Cart and Payment mandates are each encrypted to the enclave's ML-KEM-1024 key and signed with ML-DSA-65. This application only transports them. The enclave does the checking."
      : "The gateway verifies the buyer's signature and forwards three nested mandates it cannot read.",
    status: gatewayPayment && !gatewayPayment.ok ? "rejected" : "ok",
    provenance: liveMandates ? "aethernet" : "standin",
    facts: liveMandates ? enclaveFacts(liveMandates.payment) : sealedPayment ? sealFacts(sealedPayment) : undefined,
  })

  // 10. QUAS: deterministic mandate enforcement
  let policy: { pass: boolean; checks: StepCheck[]; commandSignature?: string }
  if (liveMandates) {
    const verdict = await verifyMandate(liveMandates.payment)
    policy = { pass: verdict.verified, checks: verdictChecks(verdict) }
  } else {
    const openedBundle = open<typeof bundle>(quas!, sealedPayment!.envelope)
    const verified = openedBundle.ok
      ? {
          intent: await verifyBody(publicKeys.buyer, "aethernet.message", openedBundle.value.intent.mandate, openedBundle.value.intent.signature),
          cart: await verifyBody(publicKeys.supplier, "aethernet.message", openedBundle.value.cart.mandate, openedBundle.value.cart.signature),
          payment: await verifyBody(publicKeys.buyer, "aethernet.message", openedBundle.value.payment.mandate, openedBundle.value.payment.signature),
        }
      : { intent: false, cart: false, payment: false }

    policy = openedBundle.ok
      ? enforceMandates({
          intent: openedBundle.value.intent.mandate,
          cart: openedBundle.value.cart.mandate,
          payment: openedBundle.value.payment.mandate,
          signaturesValid: verified,
          counterpartyScore: kvs.score,
          seenNonces,
        })
      : { pass: false, checks: [{ label: "Decapsulate envelope", pass: false, detail: openedBundle.reason } satisfies StepCheck] }
  }

  const firstFailure = policy.checks.find((check) => !check.pass)
  yield emit({
    id: "quas",
    tier: 3,
    actor: "quas",
    title: liveMandates
      ? policy.pass
        ? "QUAS approved the Payment Mandate pre-flight"
        : "QUAS refused the Payment Mandate"
      : policy.pass
        ? "Mandate policy engine approved the settlement command"
        : "Mandate policy engine refused to sign the settlement command",
    detail: enclave
      ? policy.pass
        ? "The Payment Mandate was decrypted and checked inside AetherNet QUAS, which returned its verdict. This is a stateless pre-flight: the full chain, replay and counterparty checks run again at settlement, and the ledger is untouched until then."
        : "The Payment Mandate was decrypted and checked inside AetherNet QUAS, which refused it. The verdict and reason below are the enclave's own, shown as returned. No ledger command is produced."
      : policy.pass
        ? "Runs in this app's server process as an open-source stand-in for the role AetherNet QUAS fills in a TEE. The envelope was opened and every mandate rule passed. These are plain comparisons, so no model can be talked around them."
        : "Runs in this app's server process as a stand-in for AetherNet QUAS. The signature on the payment is genuine, but the request breaks the buyer's own rules. Deterministic enforcement does not negotiate, and no ledger command is produced.",
    status: policy.pass ? "ok" : "rejected",
    provenance: enclave ? "aethernet" : "standin",
    checks: policy.checks,
  })

  if (!policy.pass) {
    yield* finalize(
      "blocked",
      `Payment of ${usd(payment.amountUsd)} refused. The buyer's ${usd(intent.ceilingUsd)} ceiling held and no funds moved.`,
      firstFailure?.label ?? "Mandate enforcement",
      0,
    )
    return
  }

  // 11. Escrow on the ledger
  const escrowId = ledgerId(`escrow:${payment.mandateId}`)
  const escrowCommand = { template: "Kronova.Settlement:ConditionalEscrow", escrowId, amountUsd: payment.amountUsd, asset: payment.asset }
  const escrowSignatureBytes = enclave ? null : byteLength((await signBody(quas!, "aethernet.message", escrowCommand)).signature)

  yield emit({
    id: "escrow",
    tier: 4,
    actor: "canton",
    title: "Funds locked in a conditional escrow contract",
    detail: enclave
      ? "The escrow lock is modelled in this application. The real ledger transaction is executed by AetherNet at settlement, once delivery is proven."
      : "The policy engine signs a ledger command and the escrow is created. This ledger layer is modelled here; the command signature is real ML-DSA.",
    status: "ok",
    provenance: "simulated",
    facts: [
      { label: "Contract", value: escrowCommand.template, mono: true },
      { label: "Contract ID", value: escrowId.slice(0, 26) + "…", mono: true },
      { label: "Locked", value: `${usd(payment.amountUsd)} ${payment.asset}` },
      {
        label: "Command signature",
        value: escrowSignatureBytes === null ? "Executed by AetherNet at settlement" : `${escrowSignatureBytes} bytes ML-DSA`,
      },
    ],
  })

  // 12. IoT delivery attestation
  const attestationBody = {
    shipmentId: `SHP-${intent.mandateId.slice(-6).toUpperCase()}`,
    units: cart.quantity,
    insideDeliveryGeofence: true,
    maxShockG: 2.1,
    tempRangeC: [14, 22],
    deliveredAt: new Date().toISOString(),
  }
  const deliverySignature = await signBody(iot, "aethernet.attestation", attestationBody)
  const deliveryVerified = await verifyBody(publicKeys.iot, "aethernet.attestation", attestationBody, deliverySignature)
  const deliveryChecks: StepCheck[] = [
    { label: "Sensor ML-DSA signature", pass: deliveryVerified, detail: `Device key pqc_${shortKey(iot.keyId)}… is the one bound in the mandate` },
    { label: "Device matches mandate", pass: deliverySignature.keyId === payment.escrow.deviceKeyId, detail: "Release condition names this sensor" },
    { label: "Full quantity delivered", pass: attestationBody.units === payment.escrow.units, detail: `${attestationBody.units.toLocaleString("en-US")} of ${payment.escrow.units.toLocaleString("en-US")} units` },
    { label: "Shock within limit", pass: attestationBody.maxShockG <= payment.escrow.maxShockG, detail: `${attestationBody.maxShockG} g against a ${payment.escrow.maxShockG} g limit` },
    { label: "Inside delivery geofence", pass: attestationBody.insideDeliveryGeofence, detail: "Receiving dock confirmed" },
    ...(fleetDevice
      ? [
          { label: "Device registered to this account", pass: true, detail: `${fleetDevice.name} in your IoT Command Center` },
          {
            label: "Device reporting",
            pass: fleetDevice.status !== "offline" && fleetDevice.status !== "inactive",
            detail: `Status ${fleetDevice.status}${fleetDevice.lastSeen ? `, last seen ${fleetDevice.lastSeen.slice(0, 16).replace("T", " ")} UTC` : ""}`,
          },
        ]
      : []),
  ]
  const deliveryOk = deliveryChecks.every((check) => check.pass)

  yield emit({
    id: "delivery",
    tier: 1,
    actor: "iot",
    title: fleetDevice ? `${fleetDevice.name} signs a delivery attestation` : "Cargo sensor signs a delivery attestation",
    detail: fleetDevice
      ? "The sensor is a device from your IoT Command Center, and its status is checked live. Shock and geofence readings are modelled, and the signing key is generated for each run because the device registry does not store device keys yet. The signing and verification are real."
      : "The readings are scripted because your IoT Command Center has no registered devices. The signing and verification are real. Register a device and this step uses it.",
    status: deliveryOk ? "ok" : "rejected",
    provenance: "simulated",
    facts: fleetDevice
      ? [
          { label: "Device", value: `${fleetDevice.name} (${fleetDevice.deviceType})` },
          ...(fleetDevice.site ? [{ label: "Site", value: fleetDevice.site }] : []),
          ...(fleetDevice.firmware ? [{ label: "Firmware", value: fleetDevice.firmware }] : []),
          ...(fleetDevice.cargoTempC !== null ? [{ label: "Last cargo temperature", value: `${fleetDevice.cargoTempC} °C` }] : []),
        ]
      : undefined,
    checks: deliveryChecks,
  })

  if (!deliveryOk) {
    yield* finalize("blocked", "Delivery proof failed verification. Escrow stays locked.", "IoT attestation", 0)
    return
  }

  // 13. Atomic settlement
  let cantonTransactionId: string | null = null
  if (liveMandates) {
    const settlement = await settleMandates(liveMandates)
    if (!settlement.settled) {
      yield emit({
        id: "settle",
        tier: 3,
        actor: "quas",
        title: "QUAS refused to settle",
        detail:
          "At settlement the enclave re-checks the whole mandate chain, replays and the counterparty score before touching the ledger. It refused, and its reason is shown as returned.",
        status: "rejected",
        provenance: "aethernet",
        checks: [{ label: reasonLabel(settlement.reason), pass: false, detail: `HTTP ${settlement.httpStatus}: ${settlement.message}` }],
      })
      yield* finalize("blocked", "Settlement refused by QUAS. No funds moved.", reasonLabel(settlement.reason), 0)
      return
    }
    cantonTransactionId = settlement.cantonTransactionId ?? null
  }

  const settlementId = cantonTransactionId ?? ledgerId(`settle:${payment.mandateId}:${deliverySignature.signature.slice(0, 16)}`)
  yield emit({
    id: "settle",
    tier: 4,
    actor: "canton",
    title: "Escrow released: atomic delivery-versus-payment",
    detail: cantonTransactionId
      ? "AetherNet verified the mandate chain and executed the settlement on the Canton ledger. This application never connects to the ledger and only received the transaction id."
      : "Payment and title transfer in one transaction, as a ledger would settle it. The ledger is modelled in this demo; no Canton network is involved.",
    status: "ok",
    provenance: cantonTransactionId ? "aethernet" : "simulated",
    facts: [
      cantonTransactionId
        ? { label: "Canton transaction ID", value: cantonTransactionId, mono: true }
        : { label: "Settlement ID", value: settlementId.slice(0, 26) + "…", mono: true },
      { label: "Paid to Helix Precision", value: `${usd(payment.amountUsd)} ${payment.asset}` },
      { label: "Record type", value: "Controllable electronic record (UCC Article 12)" },
      ...(cantonTransactionId ? [] : [{ label: "Modelled visibility", value: "Meridian, Helix and the policy engine only" }]),
    ],
  })

  yield* finalize(
    "settled",
    `${usd(payment.amountUsd)} settled against IoT-verified delivery of ${cart.quantity.toLocaleString("en-US")} units.`,
    null,
    payment.amountUsd,
  )
}

export async function recordA2ATask(
  ctx: RunContext,
  summary: { scenario: string; outcome: string; headline: string; auditRoot: string; amountUsd: number; confidence?: number },
  target = { address: "aethernet://demo/meridian-helix", demo: "aethernet-settlement" },
): Promise<{ taskId: string | null; note: string | null }> {
  if (!ctx.supabase || !ctx.userId) return { taskId: null, note: "Not recorded: sign in to save runs as A2A tasks" }
  try {
    const client = createKronovaA2AClient({ supabase: ctx.supabase, userId: ctx.userId, aethernetAddress: target.address })
    const created = await client.sendMessage({
      message: {
        messageId: `msg-${randomUUID()}`,
        role: "agent",
        parts: [
          { type: "text", text: `AetherNet demo (${summary.scenario}): ${summary.headline}` },
          { type: "data", data: { demo: target.demo, ...summary } },
        ],
      },
      metadata: { demo: target.demo, scenario: summary.scenario },
    })
    if (!("status" in created) || !("id" in created)) return { taskId: null, note: "A2A task was not created" }

    await client.updateTaskStatus(created.id, {
      state: summary.outcome === "settled" ? "completed" : summary.outcome === "held" ? "input-required" : "rejected",
      timestamp: new Date().toISOString(),
    })
    return { taskId: created.id, note: null }
  } catch (error) {
    const code = error instanceof Error ? error.message : "unknown error"
    return { taskId: null, note: `Not recorded: ${code}` }
  }
}
