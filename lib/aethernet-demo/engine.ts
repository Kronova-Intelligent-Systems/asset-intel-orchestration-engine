import { createPublicKey } from "node:crypto"
import type { KeyObject } from "node:crypto"
import { signDetached } from "@/lib/pqc/crypto"
import { canonicalJson, keyIdFor } from "@/lib/pqc/envelope"
import { flipByte, sealForEnclave, sha256Hex, type Identity, type PqcEncryption } from "./crypto"

/**
 * Engine seam for the settlement demo.
 *
 * "standin" runs the open-source QUAS and KVS stand-ins in this server process.
 * "aethernet" talks to the AetherNet Rust TEE gateway at AETHERNET_BASE_URL. There is deliberately no default URL:
 * without it the engine is unavailable and runs use the stand-ins.
 *
 * In live mode this app is a transport layer. It collects signatures, seals payloads to the enclave's ML-KEM key and
 * posts them. It does not check nonces, ceilings or the mandate chain itself: the TEE is the authority, and its
 * rejection reasons are shown as returned.
 *
 *   GET  ENCLAVE_KEY_PATH   -> { algorithm: "ML-KEM-1024", publicKey, expiresAt }          (default path, override with AETHERNET_ENCLAVE_KEY_PATH)
 *   POST /api/v1/auth/attest -> { status: "VERIFIED", kyaLevel, platformAttestation } | 403 { status: "DENIED", reason }
 *   POST /api/v1/kvs/score   -> { riskScore, similarityConfidence, isKvsLive, recommendation } | 404 { status, message }
 *   POST /api/v1/quas/verify -> 200 { verified: true, policyId, clearance, message }
 *                               400/401 { verified: false, reason, message }
 *   POST /api/v1/settle      body { intent, cart, payment } (three sealed, signed mandates; the TEE is stateless)
 *                            -> 200 { status: "SETTLED", cantonTransactionId, message }
 *                               400 { status: "REJECTED_QUAS_POLICY", message }
 *
 * Every request carries `x-api-key`. Mandates are signed with ML-DSA-65, the algorithm of the provisioned agents.
 */

const BASE_URL = (process.env.AETHERNET_BASE_URL ?? "").trim().replace(/\/$/, "")
const ENCLAVE_KEY_PATH = process.env.AETHERNET_ENCLAVE_KEY_PATH?.trim() || "/api/v1/enclave/public-key"
const REQUEST_TIMEOUT_MS = 20_000
const HEALTH_TTL_MS = 15_000

/** DER prefix that turns a raw 1,568-byte ML-KEM-1024 public key into SubjectPublicKeyInfo. */
const ML_KEM_1024_SPKI_PREFIX = Buffer.from("3082063230 0b0609608648016503040403 038206210 0".replace(/\s/g, ""), "hex")
const ML_KEM_1024_RAW_BYTES = 1568

let healthCache: { at: number; ok: boolean } | null = null

function authHeaders(): Record<string, string> {
  const key = process.env.AETHERNET_API_KEY ?? process.env.AETHER_API_KEY
  return { "Content-Type": "application/json", ...(key ? { "x-api-key": key } : {}) }
}

/** The kill switch: nothing routes to the gateway until this is set to "true". */
export function aethernetLiveEnabled(): boolean {
  return process.env.AETHERNET_LIVE_ENABLED === "true"
}

async function aethernetReachable(): Promise<boolean> {
  if (!BASE_URL) return false
  if (healthCache && Date.now() - healthCache.at < HEALTH_TTL_MS) return healthCache.ok
  let ok = false
  try {
    const response = await fetch(`${BASE_URL}${ENCLAVE_KEY_PATH}`, { headers: authHeaders(), signal: AbortSignal.timeout(2_500), cache: "no-store" })
    ok = response.ok
  } catch {
    ok = false
  }
  healthCache = { at: Date.now(), ok }
  return ok
}

/**
 * Pilot partners are listed by user id or email in AETHERNET_PILOT_ALLOWLIST (comma separated).
 * An entry of "*" opens the engine to every signed-in user, for internal demos.
 */
function isPilotPartner(user: { id: string; email?: string | null }): boolean {
  const entries = (process.env.AETHERNET_PILOT_ALLOWLIST ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
  if (entries.includes("*")) return true
  return entries.includes(user.id.toLowerCase()) || (user.email ? entries.includes(user.email.toLowerCase()) : false)
}

/** True only when the switch is on, the gateway answers, and this user belongs to a pilot partner. */
export async function engineReadyFor(user: { id: string; email?: string | null }): Promise<boolean> {
  if (!aethernetLiveEnabled() || !isPilotPartner(user)) return false
  return aethernetReachable()
}

interface HttpResult<T> {
  status: number
  body: T | null
  /** Set only for transport failures: timeout, connection refused or a non-JSON body. */
  error?: string
}

async function request<T>(path: string, body?: unknown): Promise<HttpResult<T>> {
  try {
    const response = await fetch(`${BASE_URL}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: authHeaders(),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
    })
    const parsed = (await response.json().catch(() => null)) as T | null
    if (parsed === null) return { status: response.status, body: null, error: `Gateway returned ${response.status} without a JSON body` }
    return { status: response.status, body: parsed }
  } catch (error) {
    return { status: 0, body: null, error: error instanceof Error ? error.message : "Gateway unreachable" }
  }
}

// ---- Enclave key exchange ---------------------------------------------------------------------------------------

export interface EnclaveKey {
  algorithm: "ML-KEM-1024"
  keyId: string
  kemPublic: KeyObject
  expiresAt: string
}

/** Fetch the enclave's ML-KEM public key. Called when a live run starts; the key is held only for that run. */
export async function loadEnclaveKey(): Promise<EnclaveKey> {
  const { status, body, error } = await request<{ algorithm?: string; publicKey?: string; expiresAt?: string }>(ENCLAVE_KEY_PATH)
  if (!body?.publicKey || body.algorithm !== "ML-KEM-1024") {
    throw new Error(error ?? `Enclave key endpoint returned ${status} without an ML-KEM-1024 public key`)
  }
  if (body.expiresAt && Date.parse(body.expiresAt) <= Date.now()) {
    throw new Error(`Enclave public key expired at ${body.expiresAt}`)
  }
  const bytes = Buffer.from(body.publicKey, "base64")
  const spki = bytes.length === ML_KEM_1024_RAW_BYTES ? Buffer.concat([ML_KEM_1024_SPKI_PREFIX, bytes]) : bytes
  return {
    algorithm: "ML-KEM-1024",
    keyId: keyIdFor(new Uint8Array(bytes)),
    kemPublic: createPublicKey({ key: spki, format: "der", type: "spki" }),
    expiresAt: body.expiresAt ?? "",
  }
}

// ---- Provisioned agents -----------------------------------------------------------------------------------------

type AgentRole = "BUYER" | "SUPPLIER"

/**
 * The gateway only verifies agents whose public key is registered on the ledger. When AETHERNET_<ROLE>_AGENT_ID,
 * _DSA_PUBLIC and _DSA_PRIVATE (ML-DSA-65, base64) are set, the run signs as that registered agent. Otherwise the run keeps
 * its generated key, and the gateway will answer DENIED, which the demo reports as it is.
 */
export function provisionAgent(identity: Identity, role: AgentRole): { identity: Identity; agentId: string; provisioned: boolean } {
  const agentId = process.env[`AETHERNET_${role}_AGENT_ID`]?.trim()
  const dsaPublic = process.env[`AETHERNET_${role}_DSA_PUBLIC`]?.trim()
  const dsaPrivate = process.env[`AETHERNET_${role}_DSA_PRIVATE`]?.trim()
  if (!agentId || !dsaPublic || !dsaPrivate) {
    return { identity, agentId: `agent_${role.toLowerCase()}_${identity.keyId.replace("pqc_", "").slice(0, 8)}`, provisioned: false }
  }
  return {
    identity: { ...identity, dsaPublic, dsaPrivate, keyId: keyIdFor(new Uint8Array(Buffer.from(dsaPublic, "base64"))) },
    agentId,
    provisioned: true,
  }
}

// ---- KYA attestation --------------------------------------------------------------------------------------------

export interface AttestResult {
  verified: boolean
  kyaLevel?: string
  reason?: string
  platform?: { enclaveHash: string; hardwareQuote: string; timestamp: string }
  error?: string
}

export async function attestAgent(input: { agentId: string; publicKey: string }): Promise<AttestResult> {
  const { status, body, error } = await request<{
    status?: string
    kyaLevel?: string
    reason?: string
    platformAttestation?: { enclaveHash: string; hardwareQuote: string; timestamp: string }
  }>("/api/v1/auth/attest", { agentId: input.agentId, publicKey: input.publicKey, algorithm: "ML-DSA-65" })
  if (!body) return { verified: false, error: error ?? `Attestation returned ${status}` }
  return {
    verified: status === 200 && body.status === "VERIFIED",
    kyaLevel: body.kyaLevel,
    reason: body.reason,
    platform: body.platformAttestation,
  }
}

// ---- KVS counterparty risk --------------------------------------------------------------------------------------

export interface KvsScoreResult {
  ok: boolean
  riskScore?: number
  similarityConfidence?: number
  isKvsLive?: boolean
  recommendation?: string
  message?: string
}

export async function scoreCounterparty(input: { counterpartyId: string; context: string }): Promise<KvsScoreResult> {
  const { status, body, error } = await request<{
    riskScore?: number
    similarityConfidence?: number
    isKvsLive?: boolean
    recommendation?: string
    message?: string
  }>("/api/v1/kvs/score", { counterpartyId: input.counterpartyId, contextHash: sha256Hex(input.context) })
  if (!body || status !== 200 || typeof body.riskScore !== "number") {
    return { ok: false, message: body?.message ?? error ?? `KVS returned ${status}` }
  }
  return { ok: true, ...body }
}

// ---- Mandates ---------------------------------------------------------------------------------------------------

export type MandateType = "INTENT" | "CART" | "PAYMENT"

export interface MandateEnvelope {
  mandateId: string
  agentId: string
  mandateType: MandateType
  payload: PqcEncryption
  signature: { algorithm: "ML-DSA-65"; signatureBytes: string; publicKey: string }
}

/**
 * Seal a mandate to the enclave and sign it. The ML-DSA-65 signature covers the canonical JSON bytes that are encrypted
 * into the payload, which is what the enclave recovers after decapsulation.
 */
export async function buildMandateEnvelope(input: {
  enclave: EnclaveKey
  signer: Identity
  agentId: string
  mandateType: MandateType
  mandate: { mandateId: string }
  /** Demo attack: flip one bit of the signature after signing, as an on-path attacker would. */
  tamperSignature?: boolean
}): Promise<MandateEnvelope> {
  const bytes = new TextEncoder().encode(canonicalJson(input.mandate))
  const signatureBytes = await signDetached(bytes, input.signer.dsaPrivate)
  return {
    mandateId: input.mandate.mandateId,
    agentId: input.agentId,
    mandateType: input.mandateType,
    payload: sealForEnclave(input.enclave.kemPublic, bytes),
    signature: {
      algorithm: "ML-DSA-65",
      signatureBytes: input.tamperSignature ? flipByte(signatureBytes) : signatureBytes,
      publicKey: input.signer.dsaPublic,
    },
  }
}

export interface VerifyResult {
  verified: boolean
  httpStatus: number
  policyId?: string
  clearance?: string
  reason?: string
  message: string
}

/** Stateless pre-flight against the TEE's deterministic policy. A 4xx body is the verdict, not a failure. */
export async function verifyMandate(envelope: MandateEnvelope): Promise<VerifyResult> {
  const { status, body, error } = await request<{ verified?: boolean; policyId?: string; clearance?: string; reason?: string; message?: string }>(
    "/api/v1/quas/verify",
    envelope,
  )
  if (!body) return { verified: false, httpStatus: status, reason: "GATEWAY_UNAVAILABLE", message: error ?? "Gateway did not answer" }
  return {
    verified: status === 200 && body.verified === true,
    httpStatus: status,
    policyId: body.policyId,
    clearance: body.clearance,
    reason: body.reason,
    message: body.message ?? (body.verified ? "Approved" : "Rejected"),
  }
}

export interface SettleResult {
  settled: boolean
  httpStatus: number
  cantonTransactionId?: string
  reason?: string
  message: string
}

/** The master call: the TEE re-checks the whole chain, replays and counterparty score, then executes on Canton itself. */
export async function settleMandates(envelopes: { intent: MandateEnvelope; cart: MandateEnvelope; payment: MandateEnvelope }): Promise<SettleResult> {
  const { status, body, error } = await request<{ status?: string; cantonTransactionId?: string; reason?: string; message?: string }>("/api/v1/settle", envelopes)
  if (!body) return { settled: false, httpStatus: status, reason: "GATEWAY_UNAVAILABLE", message: error ?? "Gateway did not answer" }
  const settled = status === 200 && body.status === "SETTLED" && typeof body.cantonTransactionId === "string"
  return {
    settled,
    httpStatus: status,
    cantonTransactionId: body.cantonTransactionId,
    // A rejection carries its reason in `status` (for example REJECTED_QUAS_POLICY); `reason` is accepted as a fallback.
    reason: settled ? undefined : (body.status ?? body.reason),
    message: body.message ?? (settled ? "Settled" : "Rejected"),
  }
}
