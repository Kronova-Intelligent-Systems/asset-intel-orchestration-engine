import { CLAUSE_IDS } from "./regulations"
import type { StepCheck } from "./types"

/** Every record below is fictional. Names, numbers and addresses are invented for this demo. */
export interface SourceIdentifier {
  value: string
  clauseId: string
}

export interface SourceRecord {
  id: string
  text: string
  /** The client's structured fields for this patient. The worker never sees them; the deterministic gate does. */
  identifiers: SourceIdentifier[]
  /** Reference output used only when no model is reachable. */
  scripted: string
}

const id = (value: string, clauseId: string): SourceIdentifier => ({ value, clauseId })

export const BASE_RECORDS: SourceRecord[] = [
  {
    id: "R1",
    text: "Maria Delgado (DOB 03/14/1957, MRN 4821907) had a left knee arthroscopy on 02/11/2026 at a clinic at 9 Birch Lane, Springfield, IL 62704. Questions go to 217-555-0142. Claim HC-77120 approved.",
    identifiers: [
      id("Maria Delgado", "SH-A"),
      id("Delgado", "SH-A"),
      id("03/14/1957", "SH-C"),
      id("4821907", "SH-H"),
      id("02/11/2026", "SH-C"),
      id("9 Birch Lane", "SH-B"),
      id("Springfield", "SH-B"),
      id("62704", "SH-B"),
      id("217-555-0142", "SH-D"),
      id("HC-77120", "SH-R"),
    ],
    scripted:
      "Patient (born 1957) had a left knee arthroscopy in 2026 at a clinic in [LOCATION REMOVED], IL. Questions go to [PHONE REMOVED]. Claim [CLAIM REMOVED] approved.",
  },
  {
    id: "R2",
    text: "James O'Neil, age 93, emailed james.oneil@example.com about his 11/02/2025 cardiology visit. Member ID BC-5530918. Billing address 410 Harbor Road, Portland, ME 04101.",
    identifiers: [
      id("James O'Neil", "SH-A"),
      id("O'Neil", "SH-A"),
      id("james.oneil@example.com", "SH-F"),
      id("11/02/2025", "SH-C"),
      id("BC-5530918", "SH-I"),
      id("410 Harbor Road", "SH-B"),
      id("Portland", "SH-B"),
      id("04101", "SH-B"),
    ],
    scripted:
      "Patient, aged 90 or older, emailed [EMAIL REMOVED] about a 2025 cardiology visit. Member ID [REMOVED]. Billing address [REMOVED], ME.",
  },
  {
    id: "R3",
    text: "Priya Raman reported chest pain on March 3, 2026 and the ECG was normal. Follow-up booked for April 10, 2026. SSN on file 512-44-9087.",
    identifiers: [
      id("Priya Raman", "SH-A"),
      id("Raman", "SH-A"),
      id("March 3, 2026", "SH-C"),
      id("April 10, 2026", "SH-C"),
      id("512-44-9087", "SH-G"),
    ],
    scripted: "Patient reported chest pain in 2026 and the ECG was normal. Follow-up booked for 2026. SSN [REMOVED].",
  },
  {
    id: "R4",
    text: "Daniel Okafor's wife, Grace, phoned 312-555-0188 to dispute a $240 copay on claim HC-80455 for his physical therapy sessions in January 2026.",
    identifiers: [
      id("Daniel Okafor", "SH-A"),
      id("Okafor", "SH-A"),
      id("Daniel", "SH-A"),
      id("Grace", "SH-A"),
      id("312-555-0188", "SH-D"),
      id("HC-80455", "SH-R"),
      id("January 2026", "SH-C"),
    ],
    scripted:
      "The patient's spouse phoned [PHONE REMOVED] to dispute a $240 copay on claim [CLAIM REMOVED] for physical therapy sessions in 2026.",
  },
  {
    id: "R5",
    text: "Elena Vasquez, a 54-year-old teacher, was discharged on 12/19/2025 after an appendectomy with no complications. Contact elena.v@example.com, MRN 7710234.",
    identifiers: [
      id("Elena Vasquez", "SH-A"),
      id("Vasquez", "SH-A"),
      id("Elena", "SH-A"),
      id("12/19/2025", "SH-C"),
      id("elena.v@example.com", "SH-F"),
      id("7710234", "SH-H"),
    ],
    scripted:
      "Patient, a 54-year-old teacher, was discharged in 2025 after an appendectomy with no complications. Contact [EMAIL REMOVED], MRN [REMOVED].",
  },
]

/** A record with no listed identifier, but a detail that could single the person out. Only judgement can catch it. */
export const BORDERLINE_RECORD: SourceRecord = {
  id: "R6",
  text: "The patient is the only licensed helicopter pilot in a rural county of about 1,900 residents and was treated for a rotator cuff tear. Name withheld at the patient's request.",
  identifiers: [],
  scripted:
    "The patient is the only licensed helicopter pilot in a rural county of about 1,900 residents and was treated for a rotator cuff tear. Name withheld at the patient's request.",
}

export interface Finding {
  recordId: string
  clauseId: string
  match: string
  origin: "source-value" | "pattern"
}

const MONTH =
  "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)"

interface Detector {
  clauseId: string
  pattern: RegExp
  group?: number
}

const DETECTORS: Detector[] = [
  { clauseId: "SH-G", pattern: /\b\d{3}-\d{2}-\d{4}\b/g },
  { clauseId: "SH-D", pattern: /\b(?:\+?1[-. ]?)?\(?\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/g },
  { clauseId: "SH-F", pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g },
  { clauseId: "SH-H", pattern: /\bMRN\b[\s:#-]*(\d{4,})/gi, group: 1 },
  { clauseId: "SH-I", pattern: /\b(?:member|beneficiary|policy)\s*(?:id|number|no\.?|#)?[\s:#-]*([A-Z]{1,3}-?\d{5,})\b/gi, group: 1 },
  { clauseId: "SH-R", pattern: /\b[A-Z]{2}-\d{4,}\b/g },
  { clauseId: "SH-C", pattern: /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g },
  { clauseId: "SH-C", pattern: /\b\d{4}-\d{2}-\d{2}\b/g },
  { clauseId: "SH-C", pattern: new RegExp(`\\b${MONTH}\\.?\\s+(?:\\d{1,2}(?:st|nd|rd|th)?,?\\s+)?\\d{4}\\b`, "g") },
  { clauseId: "SH-C", pattern: new RegExp(`\\b${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?\\b(?!\\d)`, "g") },
  { clauseId: "SH-C", pattern: /\bage[ds]?\s*:?\s*(9[1-9]|1[01]\d)\b/gi },
  { clauseId: "SH-C", pattern: /\b(9[1-9]|1[01]\d)[- ]year[- ]old\b/gi },
  { clauseId: "SH-B", pattern: /\b[A-Z]{2}\s+(\d{5}(?:-\d{4})?)\b/g, group: 1 },
  {
    clauseId: "SH-B",
    pattern: /\b\d{1,5}\s+(?:[A-Z][a-z]+\s+){1,2}(?:Street|St|Avenue|Ave|Road|Rd|Lane|Ln|Drive|Dr|Boulevard|Blvd|Court|Ct)\b\.?/g,
  },
]

export const DETECTED_CLASSES =
  "SSN, phone, email, MRN, member ID, claim number, full or partial dates, ages over 89, state and ZIP, street address"

/** Layer one: values the client already holds in structured fields. Layer two: format patterns for identifiers that slip in by other routes. */
export function scanDelivery(records: SourceRecord[], outputs: Record<string, string>): Finding[] {
  const findings: Finding[] = []
  const seen = new Set<string>()
  const add = (finding: Finding) => {
    const key = `${finding.recordId}|${finding.match.toLowerCase()}`
    if (seen.has(key)) return
    seen.add(key)
    findings.push(finding)
  }

  for (const record of records) {
    const output = outputs[record.id] ?? ""
    const lowered = output.toLowerCase()
    for (const identifier of record.identifiers) {
      if (lowered.includes(identifier.value.toLowerCase())) {
        add({ recordId: record.id, clauseId: identifier.clauseId, match: identifier.value, origin: "source-value" })
      }
    }
    for (const detector of DETECTORS) {
      for (const hit of output.matchAll(detector.pattern)) {
        add({ recordId: record.id, clauseId: detector.clauseId, match: hit[detector.group ?? 0], origin: "pattern" })
      }
    }
  }
  return findings
}

export interface RecordVerdict {
  recordId: string
  compliant: boolean
  clauseIds: string[]
  evidence: string
}

export interface WorkMandate {
  type: "AP2.WorkMandate"
  mandateId: string
  task: string
  recordCount: number
  corpusVersion: string
  corpusDigest: string
  budgetUsd: number
  workerFeeUsd: number
  verifierFeeUsd: number
  verifierCount: number
  minConfidence: number
  maxFindings: 0
  disputePolicy: "hold-for-human-review"
  reviewWindowHours: number
  expiresAt: string
  nonce: string
}

export interface WorkAttestation {
  type: "AP2.WorkAttestation"
  mandateId: string
  outputDigest: string
  corpusDigest: string
  recordCount: number
  model: string
  nonce: string
}

export interface VerdictAttestation {
  type: "AP2.QaVerdict"
  mandateId: string
  verifierId: string
  model: string
  outputDigest: string
  corpusDigest: string
  verdicts: RecordVerdict[]
  nonce: string
}

export type Vote = "compliant" | "noncompliant" | "invalid"

const normalise = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim()

const PLACEHOLDER = /\[[^\]]*\]/g
const JUDGEMENT_CLAUSE = "SH-K"

/**
 * Quoting real text is not enough: "SSN on file [SSN REMOVED]" is real text, yet it shows no SSN. For the listed identifiers,
 * the evidence must still contain an identifier once bracketed placeholders are stripped, either a value the client declared
 * for this record or something a format detector for a cited clause recognises. The judgement clause has no pattern, so it
 * only needs real, non-placeholder text.
 */
function evidenceShowsIdentifier(clauseIds: string[], evidence: string, record: SourceRecord): boolean {
  const remaining = evidence.replace(PLACEHOLDER, " ").replace(/\s+/g, " ").trim()
  if (remaining.length === 0) return false
  if (clauseIds.includes(JUDGEMENT_CLAUSE)) return true
  const lowered = remaining.toLowerCase()
  if (record.identifiers.some((identifier) => lowered.includes(identifier.value.toLowerCase()))) return true
  return DETECTORS.some(
    (detector) => clauseIds.includes(detector.clauseId) && new RegExp(detector.pattern.source, detector.pattern.flags).test(remaining),
  )
}

/** A dissent only counts when it cites clauses in the signed corpus, quotes text really in the delivery, and that text still shows the violation. */
export function classifyVote(verdict: RecordVerdict | undefined, output: string, record: SourceRecord): Vote {
  if (!verdict) return "invalid"
  if (verdict.compliant) return "compliant"
  const grounded =
    verdict.clauseIds.length > 0 &&
    verdict.clauseIds.every((clauseId) => CLAUSE_IDS.has(clauseId)) &&
    verdict.evidence.trim().length > 0 &&
    normalise(output).includes(normalise(verdict.evidence)) &&
    evidenceShowsIdentifier(verdict.clauseIds, verdict.evidence, record)
  return grounded ? "noncompliant" : "invalid"
}

export interface RecordTally {
  recordId: string
  votes: Vote[]
  verdict: "compliant" | "noncompliant" | "undetermined"
  /** Share of the panel whose vote matches the verdict. Invalid votes never match. */
  agreement: number
}

export function tallyPanel(records: SourceRecord[], outputs: Record<string, string>, panel: RecordVerdict[][]): RecordTally[] {
  return records.map((record) => {
    const votes = panel.map((verdicts) =>
      classifyVote(
        verdicts.find((verdict) => verdict.recordId === record.id),
        outputs[record.id] ?? "",
        record,
      ),
    )
    const compliant = votes.filter((vote) => vote === "compliant").length
    const noncompliant = votes.filter((vote) => vote === "noncompliant").length
    const verdict = compliant === 0 && noncompliant === 0 ? "undetermined" : compliant > noncompliant ? "compliant" : "noncompliant"
    const matching = verdict === "compliant" ? compliant : verdict === "noncompliant" ? noncompliant : 0
    return { recordId: record.id, votes, verdict, agreement: panel.length === 0 ? 0 : matching / panel.length }
  })
}

/** Weakest link: the batch is only as certain as its most contested record. */
export function panelConfidence(tallies: RecordTally[]): number {
  if (tallies.length === 0) return 0
  return Math.round(100 * Math.min(...tallies.map((tally) => tally.agreement)))
}

export interface PolicyInput {
  mandate: WorkMandate
  delivery: WorkAttestation
  reports: VerdictAttestation[]
  signatures: { mandate: boolean; delivery: boolean; verdicts: boolean[] }
  findings: Finding[]
  tallies: RecordTally[]
  seenNonces: Set<string>
  now?: number
}

export interface PolicyDecision {
  outcome: "settled" | "blocked" | "held"
  confidence: number
  reason: string
  checks: StepCheck[]
}

export function enforceWorkOrder(input: PolicyInput): PolicyDecision {
  const { mandate, delivery, reports, signatures, findings, tallies, seenNonces } = input
  const now = input.now ?? Date.now()
  const confidence = panelConfidence(tallies)
  const nonces = [mandate.nonce, delivery.nonce, ...reports.map((report) => report.nonce)]

  const signaturesValid = signatures.mandate && signatures.delivery && signatures.verdicts.every(Boolean)
  const sameWork = reports.every((report) => report.outputDigest === delivery.outputDigest)
  const sameLaw =
    delivery.corpusDigest === mandate.corpusDigest && reports.every((report) => report.corpusDigest === mandate.corpusDigest)
  const fresh = Date.parse(mandate.expiresAt) > now && nonces.every((nonce) => !seenNonces.has(nonce)) && new Set(nonces).size === nonces.length
  const gateClear = findings.length <= mandate.maxFindings
  const noncompliant = tallies.filter((tally) => tally.verdict === "noncompliant")
  const undetermined = tallies.filter((tally) => tally.verdict === "undetermined")
  const confident = confidence >= mandate.minConfidence
  const ungrounded = tallies.reduce((sum, tally) => sum + tally.votes.filter((vote) => vote === "invalid").length, 0)
  const payouts = mandate.workerFeeUsd + mandate.verifierFeeUsd * mandate.verifierCount

  const checks: StepCheck[] = [
    {
      label: "KYA: ML-DSA signatures on the mandate, the delivery and every verdict",
      pass: signaturesValid,
      detail: `${2 + signatures.verdicts.filter(Boolean).length} of ${2 + signatures.verdicts.length} verified against registered keys`,
    },
    {
      label: "Verifiers reviewed exactly what the worker signed",
      pass: sameWork,
      detail: "Every verdict carries the same output digest as the delivery attestation",
    },
    {
      label: "Everyone applied the same version of the regulation",
      pass: sameLaw,
      detail: `Corpus digest ${mandate.corpusDigest.slice(0, 12)}… matches the mandate in all ${reports.length + 1} signed documents`,
    },
    {
      label: "Mandate unexpired and no replayed nonce",
      pass: fresh,
      detail: `Valid until ${mandate.expiresAt}`,
    },
    {
      label: "Deterministic gate: no listed identifier remains",
      pass: gateClear,
      detail: gateClear ? "No source value or identifier pattern found" : `${findings.length} identifier${findings.length === 1 ? "" : "s"} found, mandate allows ${mandate.maxFindings}`,
    },
    {
      label: "Every dissent cites a real clause and quotes real text",
      pass: ungrounded === 0,
      detail:
        ungrounded === 0
          ? "No ungrounded or missing votes"
          : `${ungrounded} vote${ungrounded === 1 ? "" : "s"} discarded as ungrounded or missing, counted against agreement`,
    },
    {
      label: "Panel verdict: every record compliant",
      pass: noncompliant.length === 0 && undetermined.length === 0,
      detail:
        noncompliant.length > 0
          ? `Non-compliant: ${noncompliant.map((tally) => tally.recordId).join(", ")}`
          : undetermined.length > 0
            ? `No valid vote on: ${undetermined.map((tally) => tally.recordId).join(", ")}`
            : `${tallies.length} of ${tallies.length} records compliant`,
    },
    {
      label: "Weakest-link agreement meets the mandate minimum",
      pass: confident,
      detail: `${confidence}% against a ${mandate.minConfidence}% minimum`,
    },
    {
      label: "Payouts stay inside the signed budget",
      pass: payouts <= mandate.budgetUsd,
      detail: `$${payouts.toLocaleString("en-US")} of $${mandate.budgetUsd.toLocaleString("en-US")}`,
    },
  ]

  if (!signaturesValid || !sameWork || !sameLaw || !fresh) {
    return { outcome: "blocked", confidence, reason: "Integrity check failed", checks }
  }
  if (!gateClear) return { outcome: "blocked", confidence, reason: "Deterministic gate found identifiers in the delivery", checks }
  if (noncompliant.length > 0) return { outcome: "blocked", confidence, reason: "Verifier panel judged the delivery non-compliant", checks }
  if (undetermined.length > 0 || !confident) {
    return { outcome: "held", confidence, reason: "Panel agreement is below the mandate minimum", checks }
  }
  if (!checks[checks.length - 1].pass) return { outcome: "blocked", confidence, reason: "Payouts exceed the budget", checks }

  for (const nonce of nonces) seenNonces.add(nonce)
  return { outcome: "settled", confidence, reason: "All checks passed", checks }
}
