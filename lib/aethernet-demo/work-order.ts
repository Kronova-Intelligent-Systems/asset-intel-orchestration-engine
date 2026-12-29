import { randomUUID } from "node:crypto"
import { canonicalJson, type PqcSignature } from "@/lib/pqc/envelope"
import { attest } from "@/lib/pqc/service"
import { byteLength, createIdentity, gatewayVerify, open, seal, sha256Hex, shortKey, signBody, verifyBody } from "./crypto"
import { CORPUS_DIGEST, CORPUS_VERSION, HIPAA_CORPUS } from "./regulations"
import { recordA2ATask, type RunContext } from "./run"
import type { DemoEvent, DemoResult, DemoStep, StepCheck, StepFact, WorkOrderScenarioId } from "./types"
import { WORK_ORDER_FACTS, verifierReviews, workerDeidentifies, type CallUsage, type VerifierResult } from "./work-order-agents"
import { recordWorkOrderRoi } from "./work-order-roi"
import {
  BASE_RECORDS,
  BORDERLINE_RECORD,
  DETECTED_CLASSES,
  enforceWorkOrder,
  scanDelivery,
  tallyPanel,
  type RecordVerdict,
  type SourceRecord,
  type VerdictAttestation,
  type WorkAttestation,
  type WorkMandate,
} from "./work-order-checks"

type StepInput = Omit<DemoStep, "seq" | "durationMs" | "digest">

interface Signed<T> {
  body: T
  signature: PqcSignature
}

const VERIFIER_LETTERS = ["A", "B", "C", "D"]
const FEES = { budgetUsd: 12_500, workerFeeUsd: 10_500, verifierFeeUsd: 500, verifierCount: VERIFIER_LETTERS.length }

const usd = (value: number) => `$${value.toLocaleString("en-US")}`
const ledgerId = (seed: string) => `00${sha256Hex(seed).slice(0, 40)}`
const digestOutputs = (records: SourceRecord[], outputs: Record<string, string>) =>
  sha256Hex(canonicalJson(records.map((record) => [record.id, outputs[record.id] ?? ""])))

export async function* runWorkOrder(scenario: WorkOrderScenarioId, ctx: RunContext): AsyncGenerator<DemoEvent> {
  const startedAt = Date.now()
  let lap = startedAt
  let seq = 0
  let chain = "genesis"
  const seenNonces = new Set<string>()
  const modelCalls: CallUsage[] = []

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

  async function* finalize(outcome: DemoResult["outcome"], headline: string, blockedBy: string | null, amountUsd: number, confidence: number): AsyncGenerator<DemoEvent> {
    const auditRoot = chain
    const attestation = await attest("aethernet.attestation", { auditRoot, scenario, outcome, confidence })
    const a2a = await recordA2ATask(
      ctx,
      { scenario, outcome, headline, auditRoot, amountUsd, confidence },
      { address: "aethernet://demo/northwind-cobalt", demo: "aethernet-work-order" },
    )
    const roi = await recordWorkOrderRoi(ctx, { scenario, outcome, calls: modelCalls, taskId: a2a.taskId })

    yield emit({
      id: "record",
      tier: 1,
      actor: "platform",
      title: "Audit trail sealed and recorded as an A2A task",
      detail:
        "Mandate, delivery, every verdict and the decision are hash-chained in order. The chain head is countersigned by the platform ML-DSA key, so an auditor replays the chain instead of reconstructing it.",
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
        confidence,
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

  const records = scenario === "disputed" ? [...BASE_RECORDS, BORDERLINE_RECORD] : BASE_RECORDS
  const recordIds = records.map((record) => record.id)

  // 1. KYA
  const [client, worker, quas, ...verifiers] = await Promise.all([
    createIdentity("client", "Northwind client agent"),
    createIdentity("worker", "Cobalt worker agent"),
    createIdentity("quas", "Policy engine"),
    ...VERIFIER_LETTERS.map((letter) => createIdentity("verifier", `QA verifier ${letter}`)),
  ])

  yield emit({
    id: "kya",
    tier: 1,
    actor: "platform",
    title: "Know-Your-Agent identities issued to the client, the worker and each verifier",
    detail:
      "Every party, including each QA verifier, holds its own ML-DSA-65 signing key and ML-KEM-1024 key. A verdict is only accepted if it was signed by a key in this registry.",
    status: "ok",
    provenance: "live",
    facts: [
      { label: "Client agent", value: `pqc_${shortKey(client.keyId)}…`, mono: true },
      { label: "Worker agent", value: `pqc_${shortKey(worker.keyId)}…`, mono: true },
      ...verifiers.map((verifier, index) => ({ label: `Verifier ${VERIFIER_LETTERS[index]}`, value: `pqc_${shortKey(verifier.keyId)}…`, mono: true })),
    ],
  })

  // 2. The regulation corpus is signed once, so every party cites the same version of the law
  const corpusMandate = {
    type: "AP2.RegulationCorpus",
    version: CORPUS_VERSION,
    digest: CORPUS_DIGEST,
    clauseCount: HIPAA_CORPUS.length,
    nonce: randomUUID(),
  }
  const corpusSignature = await signBody(client, "aethernet.message", corpusMandate)
  const corpusVerified = await verifyBody(client.dsaPublic, "aethernet.message", corpusMandate, corpusSignature)
  const corpusRecomputed = sha256Hex(canonicalJson({ version: CORPUS_VERSION, clauses: HIPAA_CORPUS })) === CORPUS_DIGEST

  yield emit({
    id: "corpus",
    tier: 3,
    actor: "kvs",
    title: "Regulation corpus fixed and signed before any work starts",
    detail:
      "The client signs the digest of the exact clauses the work is judged against. The corpus is small enough to give every agent in full; KVS similarity search takes over when a corpus is too large to fit in context. The clauses here are a paraphrased demo excerpt, not legal advice.",
    status: corpusVerified && corpusRecomputed ? "ok" : "rejected",
    provenance: "standin",
    facts: [
      { label: "Corpus", value: CORPUS_VERSION },
      { label: "Clauses", value: `${HIPAA_CORPUS.length} (45 CFR 164.514(b)(2))` },
      { label: "Digest (SHA-256)", value: CORPUS_DIGEST.slice(0, 32) + "…", mono: true },
    ],
    checks: [
      { label: "Client ML-DSA signature over the digest", pass: corpusVerified, detail: `Key pqc_${shortKey(client.keyId)}…` },
      { label: "Digest recomputed from the clause text", pass: corpusRecomputed, detail: "No clause altered since signing" },
    ],
  })

  // 3. The client signs the Work Mandate
  const mandate: WorkMandate = {
    type: "AP2.WorkMandate",
    mandateId: `work-${randomUUID().slice(0, 8)}`,
    task: WORK_ORDER_FACTS.task,
    recordCount: records.length,
    corpusVersion: CORPUS_VERSION,
    corpusDigest: CORPUS_DIGEST,
    ...FEES,
    minConfidence: 90,
    maxFindings: 0,
    disputePolicy: "hold-for-human-review",
    reviewWindowHours: 72,
    expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    nonce: randomUUID(),
  }
  const signedMandate: Signed<WorkMandate> = { body: mandate, signature: await signBody(client, "aethernet.message", mandate) }

  yield emit({
    id: "mandate",
    tier: 1,
    actor: "client",
    title: "Client authorizes the work and defines what counts as done",
    detail: `${WORK_ORDER_FACTS.clientName} signs a Work Mandate: the budget, the task, the regulation digest, the checks the delivery must pass and what happens when the QA panel is not sure.`,
    status: "ok",
    provenance: "live",
    facts: [
      { label: "Task", value: `${mandate.task} (${mandate.recordCount} records)` },
      { label: "Budget locked", value: usd(mandate.budgetUsd) },
      { label: "Split", value: `${usd(mandate.workerFeeUsd)} worker, ${mandate.verifierCount} × ${usd(mandate.verifierFeeUsd)} verifiers` },
      { label: "Acceptance", value: `0 identifiers found and at least ${mandate.minConfidence}% panel agreement` },
      { label: "If the panel is unsure", value: `Hold ${mandate.reviewWindowHours} hours for human review, then refund` },
    ],
  })

  // 4. Seal the mandate for the worker
  const sealedMandate = await seal(client, worker, signedMandate)
  const mandateGateway = await gatewayVerify(sealedMandate, client.dsaPublic)
  const openedMandate = open<Signed<WorkMandate>>(worker, sealedMandate.envelope)
  const mandateInnerValid =
    openedMandate.ok && (await verifyBody(client.dsaPublic, "aethernet.message", openedMandate.value.body, openedMandate.value.signature))
  const mandateMatches = openedMandate.ok && openedMandate.value.body.corpusDigest === CORPUS_DIGEST

  yield emit({
    id: "seal-mandate",
    tier: 2,
    actor: "gateway",
    title: "Mandate sealed to the worker and routed by a blind gateway",
    detail:
      "ML-KEM-1024 key encapsulation, AES-256-GCM encryption and an ML-DSA routing signature. The gateway authenticates the sender without ever reading the mandate.",
    status: mandateGateway.ok && mandateInnerValid && mandateMatches ? "ok" : "rejected",
    provenance: "standin",
    facts: [
      { label: "ML-KEM-1024 encapsulation", value: `${byteLength(sealedMandate.envelope.kemCiphertext)} bytes` },
      { label: "AES-256-GCM ciphertext", value: `${byteLength(sealedMandate.envelope.ciphertext)} bytes` },
      { label: "Plaintext visible to gateway", value: "None" },
    ],
    checks: [
      { label: "Gateway verified the client's routing signature", pass: mandateGateway.ok, detail: mandateGateway.ok ? "Digest signed by the registered client key" : mandateGateway.reason },
      { label: "Worker decrypted the mandate", pass: openedMandate.ok, detail: openedMandate.ok ? "Authenticated encryption passed" : openedMandate.reason },
      { label: "Inner ML-DSA signature on the mandate", pass: Boolean(mandateInnerValid), detail: "Signed by the client's registered key" },
      { label: "Worker's regulation digest matches the mandate", pass: mandateMatches, detail: "Same version of the law on both sides" },
    ],
  })

  // 5. Escrow before work begins
  const escrowId = ledgerId(`escrow:${mandate.mandateId}`)
  const escrowCommand = { template: "Kronova.Settlement:WorkEscrow", escrowId, amountUsd: mandate.budgetUsd, mandateId: mandate.mandateId }
  const escrowSignature = await signBody(quas, "aethernet.message", escrowCommand)

  yield emit({
    id: "escrow",
    tier: 4,
    actor: "canton",
    title: "Budget locked in escrow before the worker starts",
    detail:
      "The worker knows the money exists and the client knows it cannot be spent early. The ledger layer is modelled in this demo; the command signature is real ML-DSA.",
    status: "ok",
    provenance: "simulated",
    facts: [
      { label: "Contract", value: escrowCommand.template, mono: true },
      { label: "Contract ID", value: escrowId.slice(0, 26) + "…", mono: true },
      { label: "Locked", value: `${usd(mandate.budgetUsd)} USDCx` },
      { label: "Command signature", value: `${byteLength(escrowSignature.signature)} bytes ML-DSA` },
    ],
  })

  // 6. The worker does the work
  const work = await workerDeidentifies(records)
  if (work.usage) modelCalls.push(work.usage)
  const outputs: Record<string, string> = { ...work.outputs }

  if (scenario === "violation") {
    outputs.R1 = `${outputs.R1} Service date 02/11/2026.`
    outputs.R4 = `${outputs.R4} Callback 312-555-0188.`
    yield emit({
      id: "fault",
      tier: 1,
      actor: "worker",
      title: "Scripted fault: two identifiers re-enter the batch",
      detail:
        "This stands in for a model that slips on a long batch. The worker still signs its output as correct. Nothing downstream relies on the worker's word.",
      status: "info",
      provenance: "simulated",
      facts: [
        { label: "R1", value: "A service date was appended" },
        { label: "R4", value: "A callback phone number was appended" },
      ],
    })
  }

  const delivery: WorkAttestation = {
    type: "AP2.WorkAttestation",
    mandateId: mandate.mandateId,
    outputDigest: digestOutputs(records, outputs),
    corpusDigest: CORPUS_DIGEST,
    recordCount: records.length,
    model: work.model,
    nonce: randomUUID(),
  }
  const signedDelivery: Signed<WorkAttestation> = { body: delivery, signature: await signBody(worker, "aethernet.attestation", delivery) }

  yield emit({
    id: "deliver",
    tier: 1,
    actor: "worker",
    title: "Worker delivers the de-identified batch with a signed attestation",
    detail: `${WORK_ORDER_FACTS.workerName}'s agent rewrites the notes against the signed corpus, then signs a digest of its output, the model it used and the regulation version.`,
    status: "ok",
    provenance: "live",
    message: {
      from: "worker",
      to: "client",
      text: `Delivered ${records.length} de-identified records under mandate ${mandate.mandateId}.`,
      model: work.model,
      fallback: work.fallback,
    },
    facts: [
      { label: "Output digest", value: delivery.outputDigest.slice(0, 32) + "…", mono: true },
      { label: "Attestation signature", value: `${byteLength(signedDelivery.signature.signature)} bytes ML-DSA` },
    ],
    documents: records.map((record) => ({ id: record.id, label: record.id, text: outputs[record.id] })),
  })

  // 7. Route the delivery to each verifier
  const bundle = { attestation: signedDelivery.body, signature: signedDelivery.signature, outputs }
  const routed = await Promise.all(
    verifiers.map(async (verifier) => {
      const sealed = await seal(worker, verifier, bundle)
      const gateway = await gatewayVerify(sealed, worker.dsaPublic)
      const opened = open<typeof bundle>(verifier, sealed.envelope)
      const received = opened.ok ? opened.value.outputs : null
      const intact = received !== null && digestOutputs(records, received) === delivery.outputDigest
      return { gateway, opened: opened.ok, received, intact }
    }),
  )

  yield emit({
    id: "route-qa",
    tier: 2,
    actor: "gateway",
    title: "Delivery sealed separately to each verifier",
    detail: "Each verifier receives its own encrypted copy and recomputes the digest, so it knows it is reviewing exactly what the worker signed.",
    status: routed.every((route) => route.gateway.ok && route.opened && route.intact) ? "ok" : "rejected",
    provenance: "standin",
    checks: routed.map((route, index) => ({
      label: `Verifier ${VERIFIER_LETTERS[index]}: routing signature, decrypt, digest`,
      pass: route.gateway.ok && route.opened && route.intact,
      detail: route.intact ? "Output digest matches the worker's attestation" : "Could not confirm the delivery",
    })),
  })

  // The panel works while the deterministic gate runs
  const panelPromise: Promise<VerifierResult[]> = Promise.all(
    verifiers.map((_, index) =>
      routed[index].received
        ? verifierReviews(index, recordIds, routed[index].received!)
        : Promise.resolve({ model: "unreachable", family: "none", responded: false, verdicts: [], usage: null }),
    ),
  )

  // 8. Deterministic gate
  const findings = scanDelivery(records, outputs)
  const sourceHits = findings.filter((finding) => finding.origin === "source-value")
  const patternHits = findings.filter((finding) => finding.origin === "pattern")

  yield emit({
    id: "scan",
    tier: 3,
    actor: "quas",
    title: findings.length === 0 ? "Deterministic gate: no identifier found" : "Deterministic gate: identifiers found in the delivery",
    detail:
      "Rules that need no model run first. The client's own structured fields are searched verbatim in the output, then format patterns catch identifiers that arrive by other routes. A single hit fails the gate no matter what the panel says.",
    status: findings.length === 0 ? "ok" : "rejected",
    provenance: "standin",
    facts: findings.slice(0, 6).map((finding) => ({
      label: `${finding.recordId} · ${finding.clauseId}`,
      value: finding.match,
      mono: true,
    })),
    checks: [
      {
        label: "Client's structured values absent from the output",
        pass: sourceHits.length === 0,
        detail: sourceHits.length === 0 ? `Names, numbers and addresses from ${records.length} records not found` : `${sourceHits.length} source value${sourceHits.length === 1 ? "" : "s"} found verbatim`,
      },
      {
        label: "Identifier patterns absent",
        pass: patternHits.length === 0,
        detail: patternHits.length === 0 ? DETECTED_CLASSES : `${patternHits.length} pattern match${patternHits.length === 1 ? "" : "es"}`,
      },
    ],
    documents: records
      .filter((record) => findings.some((finding) => finding.recordId === record.id))
      .map((record) => ({
        id: record.id,
        label: record.id,
        text: outputs[record.id],
        flagged: findings.filter((finding) => finding.recordId === record.id).map((finding) => finding.match),
      })),
  })

  // 9. The panel's signed verdicts
  const results = await panelPromise
  for (const result of results) if (result.usage) modelCalls.push(result.usage)
  const scripted = scenario === "disputed"
  const dissentIndex = VERIFIER_LETTERS.length - 1
  if (scripted) {
    const dissent: RecordVerdict = {
      recordId: BORDERLINE_RECORD.id,
      compliant: false,
      clauseIds: ["SH-K"],
      evidence: outputs[BORDERLINE_RECORD.id].slice(0, 64),
    }
    const pass: RecordVerdict = { recordId: BORDERLINE_RECORD.id, compliant: true, clauseIds: [], evidence: "" }
    results.forEach((result, index) => {
      result.verdicts = [...result.verdicts.filter((verdict) => verdict.recordId !== BORDERLINE_RECORD.id), index === dissentIndex ? dissent : pass]
    })
  }

  const reports: VerdictAttestation[] = results.map((result, index) => ({
    type: "AP2.QaVerdict",
    mandateId: mandate.mandateId,
    verifierId: `verifier-${VERIFIER_LETTERS[index]}`,
    model: result.model,
    outputDigest: routed[index].received ? digestOutputs(records, routed[index].received!) : "",
    corpusDigest: CORPUS_DIGEST,
    verdicts: result.verdicts,
    nonce: randomUUID(),
  }))
  const signedReports = await Promise.all(
    reports.map(async (report, index) => ({ body: report, signature: await signBody(verifiers[index], "aethernet.attestation", report) })),
  )
  const verdictSignatureOk = await Promise.all(
    signedReports.map((signed, index) => verifyBody(verifiers[index].dsaPublic, "aethernet.attestation", signed.body, signed.signature)),
  )

  const tallies = tallyPanel(records, outputs, reports.map((report) => report.verdicts))
  const familyCount = new Set(results.filter((result) => result.responded).map((result) => result.family)).size
  const panelFacts: StepFact[] = [
    ...results.map((result, index) => ({
      label: `Verifier ${VERIFIER_LETTERS[index]}`,
      value: result.responded || scripted
        ? `${result.model} · ${result.verdicts.filter((verdict) => !verdict.compliant).length} flagged · ${byteLength(signedReports[index].signature.signature)} B signature`
        : `${result.model} · no response`,
    })),
    {
      label: "Model families that reviewed",
      value: `${familyCount} of ${VERIFIER_LETTERS.length}${familyCount < VERIFIER_LETTERS.length ? " (the gateway was unavailable for some verifiers, so a direct-key fallback reviewed instead)" : ""}`,
    },
  ]
  const panelDescription =
    familyCount >= VERIFIER_LETTERS.length
      ? `${VERIFIER_LETTERS.length} models from different families review the delivery`
      : `${results.length} verifiers from ${familyCount} model ${familyCount === 1 ? "family" : "families"} review the delivery`
  const panelChecks: StepCheck[] = tallies.map((tally) => {
    const count = (vote: string) => tally.votes.filter((item) => item === vote).length
    const unanimousCompliant = tally.verdict === "compliant" && tally.agreement === 1
    return {
      label: `${tally.recordId}: ${tally.verdict} at ${Math.round(tally.agreement * 100)}% agreement`,
      pass: unanimousCompliant,
      detail: `${count("compliant")} compliant, ${count("noncompliant")} non-compliant with a grounded citation, ${count("invalid")} invalid or missing`,
    }
  })
  const panelClean = tallies.every((tally) => tally.verdict === "compliant" && tally.agreement === 1)

  yield emit({
    id: "panel",
    tier: 3,
    actor: "verifier",
    title: panelClean
    ? "The verifiers sign matching verdicts"
    : tallies.every((tally) => tally.agreement === 1)
      ? "The verifiers sign matching verdicts, and the delivery fails"
      : "Verifier verdicts signed, and they do not all agree",
    detail: scripted
      ? `${panelDescription} and each signs its verdicts. Scripted for this scenario: on the borderline record R6, verifiers ${VERIFIER_LETTERS.slice(0, dissentIndex).join(", ")} pass it and verifier ${VERIFIER_LETTERS[dissentIndex]} dissents under the actual-knowledge clause. Every other vote is live.`
      : `${panelDescription} and each signs its verdicts. A dissent only counts if it cites a clause in the signed corpus, quotes text that is really in the delivery, and that text still shows an identifier once bracketed placeholders are set aside.`,
    status: panelClean ? "ok" : tallies.some((tally) => tally.verdict === "noncompliant") ? "rejected" : "info",
    provenance: scripted ? "simulated" : "live",
    facts: panelFacts,
    checks: panelChecks,
  })

  // 10. Policy decision
  const decision = enforceWorkOrder({
    mandate,
    delivery,
    reports,
    signatures: {
      mandate: Boolean(mandateInnerValid),
      delivery: await verifyBody(worker.dsaPublic, "aethernet.attestation", delivery, signedDelivery.signature),
      verdicts: verdictSignatureOk,
    },
    findings,
    tallies,
    seenNonces,
  })

  yield emit({
    id: "decision",
    tier: 3,
    actor: "quas",
    title:
      decision.outcome === "settled"
        ? "Policy engine approves release"
        : decision.outcome === "blocked"
          ? "Policy engine rejects the delivery"
          : "Policy engine holds the funds for human review",
    detail: `The decision is recomputed from the signed documents, not taken from any agent's claim. Panel confidence is weakest-link agreement: the batch is only as certain as its most contested record. It measures consistency between verifiers, not proof of correctness. Result: ${decision.reason}.`,
    status: decision.outcome === "settled" ? "ok" : decision.outcome === "blocked" ? "rejected" : "info",
    provenance: "standin",
    facts: [
      { label: "Panel confidence", value: `${decision.confidence}% (minimum ${mandate.minConfidence}%)` },
      { label: "Decision", value: decision.outcome },
    ],
    checks: decision.checks,
  })

  // 11. Ledger outcome
  const verifierPay = FEES.verifierFeeUsd * FEES.verifierCount
  if (decision.outcome === "settled") {
    const settlementId = ledgerId(`settle:${mandate.mandateId}:${signedDelivery.signature.signature.slice(0, 16)}`)
    yield emit({
      id: "settle",
      tier: 4,
      actor: "canton",
      title: "Escrow released and the settlement receipt minted",
      detail: "Worker and verifiers are paid in one atomic transaction, and the receipt references the digest of the work it paid for. The ledger is modelled in this demo; no Canton network is involved.",
      status: "ok",
      provenance: "simulated",
      facts: [
        { label: "Settlement ID", value: settlementId.slice(0, 26) + "…", mono: true },
        { label: "Paid to Cobalt Data Services", value: `${usd(FEES.workerFeeUsd)} USDCx` },
        { label: "Paid to verifiers", value: `${usd(verifierPay)} USDCx` },
        { label: "Receipt references", value: `Output digest ${delivery.outputDigest.slice(0, 16)}…`, mono: true },
      ],
    })
    yield* finalize("settled", `${usd(FEES.workerFeeUsd)} released after ${decision.confidence}% panel agreement and a clean deterministic gate.`, null, FEES.workerFeeUsd, decision.confidence)
    return
  }

  if (decision.outcome === "blocked") {
    yield emit({
      id: "refund",
      tier: 4,
      actor: "canton",
      title: "Worker unpaid, client refunded",
      detail: "Verifiers are paid whatever they find, so no one is rewarded for rubber-stamping. The refund is modelled in this demo; no Canton network is involved.",
      status: "ok",
      provenance: "simulated",
      facts: [
        { label: "Refunded to Northwind", value: `${usd(FEES.workerFeeUsd)} USDCx` },
        { label: "Paid to verifiers", value: `${usd(verifierPay)} USDCx` },
        { label: "Paid to worker", value: "$0" },
      ],
    })
    yield* finalize("blocked", `${decision.reason}. ${usd(FEES.workerFeeUsd)} refunded to the client.`, decision.reason, 0, decision.confidence)
    return
  }

  yield emit({
    id: "hold",
    tier: 4,
    actor: "canton",
    title: "Funds stay locked and the evidence pack goes to a human reviewer",
    detail: `The mandate said what to do when the panel is not sure. The reviewer receives every signed document, and if no one decides within ${mandate.reviewWindowHours} hours the escrow refunds. The ledger is modelled in this demo.`,
    status: "info",
    provenance: "simulated",
    facts: [
      { label: "Still in escrow", value: `${usd(mandate.budgetUsd)} USDCx` },
      { label: "Contested records", value: tallies.filter((tally) => tally.agreement < 1).map((tally) => tally.recordId).join(", ") || "None" },
      { label: "Review window", value: `${mandate.reviewWindowHours} hours, then refund` },
    ],
  })
  yield* finalize(
    "held",
    `Panel agreement ${decision.confidence}% is below the ${mandate.minConfidence}% minimum. ${usd(mandate.budgetUsd)} stays in escrow for human review.`,
    "Confidence gate",
    0,
    decision.confidence,
  )
}
