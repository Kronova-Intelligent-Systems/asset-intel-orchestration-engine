/**
 * A2A push notifications: webhook URL validation and delivery.
 *
 * Webhook URLs come from untrusted callers, so every URL is checked before the server
 * connects to it: https only, no credentials, restricted ports, and no hostname that
 * resolves to a private, loopback, link-local or otherwise reserved address.
 */

import { lookup as dnsLookup } from "node:dns/promises"
import { request as httpsRequest } from "node:https"
import { isIP, type LookupFunction } from "node:net"

export const PUSH_EVENTS = ["status_update", "artifact_update"] as const
export type PushEvent = (typeof PUSH_EVENTS)[number]

export const MAX_PUSH_CONFIGS_PER_TASK = 5

const DELIVERY_TIMEOUT_MS = 5_000
const MAX_URL_LENGTH = 2048
const ALLOWED_PORTS = new Set(["", "443", "8443"])
const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home.arpa"]

export class PushUrlError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "PushUrlError"
  }
}

export interface PushDeps {
  lookup?: (host: string, options: { all: true }) => Promise<Array<{ address: string }>>
  fetch?: typeof fetch
}

export interface PushTarget {
  url: string
  authentication?: { schemes?: string[]; credentials?: string; token?: string } | null
}

export interface PushDeliveryResult {
  ok: boolean
  status: string
}

function isBlockedIPv4(ip: string): boolean {
  const [a, b, c] = ip.split(".").map(Number)
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a === 198 && b === 51 && c === 100) return true
  if (a === 203 && b === 0 && c === 113) return true
  return a >= 224
}

function isBlockedIPv6(raw: string): boolean {
  const ip = raw.toLowerCase().split("%")[0]

  const mappedDotted = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  if (mappedDotted) return isBlockedIPv4(mappedDotted[1])

  const mappedHex = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)
  if (mappedHex) {
    const high = parseInt(mappedHex[1], 16)
    const low = parseInt(mappedHex[2], 16)
    return isBlockedIPv4(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`)
  }

  // "::", "::1" and the deprecated IPv4-compatible range all start with "::"
  if (ip.startsWith("::")) return true

  const first = parseInt(ip.split(":")[0] || "0", 16)
  if ((first & 0xfe00) === 0xfc00) return true // unique local, fc00::/7
  if ((first & 0xffc0) === 0xfe80) return true // link local, fe80::/10
  if ((first & 0xff00) === 0xff00) return true // multicast
  if (first === 0x2002) return true // 6to4 can embed private IPv4 addresses
  return ip.startsWith("64:ff9b:") || ip.startsWith("2001:db8:")
}

function isBlockedAddress(address: string): boolean {
  return isIP(address) === 6 ? isBlockedIPv6(address) : isBlockedIPv4(address)
}

export interface ResolvedPushUrl {
  url: URL
  /** The validated address the connection must be made to. */
  address: string
  family: 4 | 6
}

/**
 * Throws PushUrlError unless the URL is safe for the server to call. Returns the URL together with
 * the address that was checked, so the caller can connect to that exact address. Resolving the
 * hostname a second time at connect time would let a DNS record change between check and use.
 */
export async function resolvePushUrl(raw: unknown, deps: PushDeps = {}): Promise<ResolvedPushUrl> {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_URL_LENGTH) {
    throw new PushUrlError(`Push notification url must be a string of at most ${MAX_URL_LENGTH} characters`)
  }

  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new PushUrlError("Push notification url is not a valid URL")
  }

  if (url.protocol !== "https:") throw new PushUrlError("Push notification url must use https")
  if (url.username || url.password) throw new PushUrlError("Push notification url must not contain credentials")
  if (!ALLOWED_PORTS.has(url.port)) throw new PushUrlError("Push notification url must use port 443 or 8443")

  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase()
  if (host === "localhost" || BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    throw new PushUrlError("Push notification url must be a public hostname")
  }

  let addresses: string[]
  if (isIP(host)) {
    addresses = [host]
  } else {
    try {
      const resolveAll: NonNullable<PushDeps["lookup"]> = deps.lookup ?? ((name, options) => dnsLookup(name, options))
      addresses = (await resolveAll(host, { all: true })).map((entry) => entry.address)
    } catch {
      throw new PushUrlError(`Push notification hostname ${host} does not resolve`)
    }
    if (addresses.length === 0) throw new PushUrlError(`Push notification hostname ${host} does not resolve`)
  }

  if (addresses.some(isBlockedAddress)) {
    throw new PushUrlError("Push notification url resolves to a private or reserved address")
  }
  return { url, address: addresses[0], family: isIP(addresses[0]) === 6 ? 6 : 4 }
}

export async function validatePushUrl(raw: unknown, deps: PushDeps = {}): Promise<URL> {
  return (await resolvePushUrl(raw, deps)).url
}

/**
 * POSTs to a URL that resolvePushUrl approved, connecting straight to the validated address
 * while keeping the hostname for TLS verification and the Host header. Redirects are never followed.
 */
export function postPinned(
  resolved: ResolvedPushUrl,
  headers: Record<string, string>,
  body: string,
  timeoutMs = DELIVERY_TIMEOUT_MS,
): Promise<{ status: number }> {
  const { url, address, family } = resolved
  const host = url.hostname.replace(/^\[|\]$/g, "")

  const lookup: LookupFunction = (_hostname, options, callback) => {
    if (options.all) callback(null, [{ address, family }])
    else callback(null, address, family)
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const timeout = new Error("timeout")
      timeout.name = "TimeoutError"
      request.destroy(timeout)
    }, timeoutMs)

    const request = httpsRequest(
      {
        hostname: host,
        port: url.port || 443,
        path: `${url.pathname}${url.search}`,
        method: "POST",
        headers: { ...headers, Host: url.host, "Content-Length": String(Buffer.byteLength(body)) },
        servername: isIP(host) ? undefined : host,
        lookup,
      },
      (response) => {
        response.on("data", () => undefined)
        response.on("end", () => {
          clearTimeout(timer)
          resolve({ status: response.statusCode ?? 0 })
        })
        response.on("error", (error) => {
          clearTimeout(timer)
          reject(error)
        })
      },
    )

    request.on("error", (error) => {
      clearTimeout(timer)
      reject(error)
    })
    request.end(body)
  })
}

function buildHeaders(target: PushTarget, event: PushEvent): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "Kronova-A2A/1.0",
    "X-Kronova-Event": event,
  }
  const auth = target.authentication
  if (auth?.token) headers["X-A2A-Notification-Token"] = auth.token
  if (auth?.credentials) {
    const scheme = auth.schemes?.[0]
    headers.Authorization = scheme ? `${scheme} ${auth.credentials}` : auth.credentials
  }
  return headers
}

/**
 * Sends one notification. Never throws: failures are reported in the result so a bad webhook
 * cannot break the request that triggered it. Redirects are not followed, because a redirect
 * could point at an internal address that validation never saw.
 */
export async function deliverPush(
  target: PushTarget,
  event: PushEvent,
  payload: unknown,
  deps: PushDeps = {},
): Promise<PushDeliveryResult> {
  try {
    const resolved = await resolvePushUrl(target.url, deps)
    const headers = buildHeaders(target, event)
    const body = JSON.stringify(payload)
    const status = deps.fetch
      ? (
          await deps.fetch(resolved.url, {
            method: "POST",
            headers,
            body,
            redirect: "manual",
            signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
          })
        ).status
      : (await postPinned(resolved, headers, body)).status
    return { ok: status >= 200 && status < 300, status: String(status) }
  } catch (error) {
    if (error instanceof PushUrlError) return { ok: false, status: `blocked: ${error.message}`.slice(0, 200) }
    const timedOut = error instanceof Error && error.name === "TimeoutError"
    return { ok: false, status: timedOut ? "error: timeout" : "error: network" }
  }
}
