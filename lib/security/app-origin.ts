import { headers } from "next/headers"

function toUrl(value: string | undefined): URL | null {
  if (!value) return null
  try {
    return new URL(value.startsWith("http") ? value : `https://${value}`)
  } catch {
    return null
  }
}

/**
 * The origin used for return and redirect URLs sent to third parties such as Stripe.
 * The request's host header is only honoured when it matches a configured or deployment host,
 * so a forged Host or X-Forwarded-Host cannot redirect users to another site.
 */
export async function resolveAppOrigin(): Promise<string> {
  const configured = [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]
    .map(toUrl)
    .filter((url): url is URL => url !== null)

  const deployment = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]
    .map(toUrl)
    .filter((url): url is URL => url !== null)

  const requestHeaders = await headers()
  const host = (requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "").split(",")[0].trim().toLowerCase()

  const match = [...configured, ...deployment].find((url) => url.host.toLowerCase() === host)
  if (match) return match.origin

  if (process.env.NODE_ENV !== "production" && /^localhost(:\d+)?$/.test(host)) return `http://${host}`

  return (configured[0] ?? deployment[0])?.origin ?? "http://localhost:3000"
}
