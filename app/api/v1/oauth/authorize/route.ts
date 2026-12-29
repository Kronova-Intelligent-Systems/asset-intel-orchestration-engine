/**
 * Kronova v1 OAuth 2.1 Authorization Endpoint
 * MCP-compliant OAuth authorization server.
 *
 * This endpoint never issues a code by itself: it records the validated request and sends the user to
 * the consent screen, where an explicit approval is required (see ./decision/route.ts).
 */

import type { NextRequest } from "next/server"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import { createAdminSupabaseClient } from "@/lib/supabase/admin"
import { redirect } from "next/navigation"
import crypto from "crypto"
import { clientKey, consumeRateLimit, rateLimitResponse } from "@/lib/security/rate-limit"

const MAX_PARAM_LENGTH = 2048

function invalid(description: string, status = 400, error = "invalid_request") {
  return Response.json({ error, error_description: description }, { status })
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)

  const clientId = searchParams.get("client_id")
  const redirectUri = searchParams.get("redirect_uri")
  const responseType = searchParams.get("response_type")
  const scope = searchParams.get("scope") || ""
  const state = searchParams.get("state")
  const codeChallenge = searchParams.get("code_challenge")
  const codeChallengeMethod = searchParams.get("code_challenge_method")

  if (!clientId || !redirectUri || !responseType) {
    return invalid("Missing required parameters: client_id, redirect_uri, response_type")
  }

  if ([clientId, redirectUri, scope, state ?? "", codeChallenge ?? ""].some((v) => v.length > MAX_PARAM_LENGTH)) {
    return invalid("Parameter too long")
  }

  if (responseType !== "code") {
    return invalid("Only 'code' response type is supported", 400, "unsupported_response_type")
  }

  // PKCE is required for OAuth 2.1
  if (!codeChallenge || codeChallengeMethod !== "S256") {
    return invalid("PKCE with S256 code challenge method is required")
  }

  const limit = await consumeRateLimit({
    bucket: `oauth-authorize:${clientKey(request)}`,
    limit: 30,
    windowSeconds: 600,
  })
  if (!limit.allowed) return rateLimitResponse(limit)

  const supabase = await createServerSupabaseClient()
  const admin = createAdminSupabaseClient()

  // Abandoned requests would otherwise accumulate, so expired ones are cleared on each new request.
  void admin
    .from("oauth_auth_requests")
    .delete()
    .lt("expires_at", new Date().toISOString())
    .then(() => undefined)

  const { data: client, error: clientError } = await admin
    .from("oauth_clients")
    .select("redirect_uris, scope")
    .eq("client_id", clientId)
    .eq("is_active", true)
    .maybeSingle()

  if (clientError || !client) {
    return invalid("Unknown or inactive client", 401, "invalid_client")
  }

  const allowedUris: string[] = client.redirect_uris || []
  if (!allowedUris.includes(redirectUri)) {
    return invalid("Invalid redirect_uri")
  }

  // A request may only ask for scopes the client was registered with.
  const allowedScopes = new Set(String(client.scope ?? "").split(/\s+/).filter(Boolean))
  const requestedScopes = scope.split(/\s+/).filter(Boolean)
  if (requestedScopes.some((s) => !allowedScopes.has(s))) {
    return invalid("Requested scope is not allowed for this client", 400, "invalid_scope")
  }

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const authRequestId = crypto.randomUUID()
  const { error: insertError } = await admin.from("oauth_auth_requests").insert({
    id: authRequestId,
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: requestedScopes.join(" "),
    state,
    code_challenge: codeChallenge,
    code_challenge_method: codeChallengeMethod,
    user_id: user?.id ?? null,
    expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  })

  if (insertError) {
    console.error("[OAuth Authorize] Failed to store authorization request:", insertError.message)
    return invalid("Could not start the authorization request", 500, "server_error")
  }

  if (!user) {
    const loginUrl = new URL("/login", request.url)
    loginUrl.searchParams.set("oauth_request", authRequestId)
    return redirect(loginUrl.toString())
  }

  const consentUrl = new URL("/oauth/authorize", request.url)
  consentUrl.searchParams.set("request", authRequestId)
  return redirect(consentUrl.toString())
}
