/**
 * Kronova v1 OAuth 2.1 Token Endpoint
 */

import type { NextRequest } from "next/server"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import { verifyClientSecret } from "@/lib/security/oauth-secret"
import crypto from "crypto"

const ACCESS_TOKEN_TTL_SECONDS = 3600
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000

function oauthError(error: string, status: number, description?: string) {
  return Response.json(description ? { error, error_description: description } : { error }, { status })
}

function formString(body: FormData, key: string): string {
  const value = body.get(key)
  return typeof value === "string" ? value : ""
}

async function issueTokens(
  supabase: Awaited<ReturnType<typeof createServerSupabaseClient>>,
  params: { clientId: string; userId: string; scope: string | null },
) {
  const accessToken = crypto.randomBytes(32).toString("hex")
  const newRefreshToken = crypto.randomBytes(32).toString("hex")

  await supabase.from("oauth_access_tokens").insert({
    token: accessToken,
    client_id: params.clientId,
    user_id: params.userId,
    scope: params.scope,
    expires_at: new Date(Date.now() + ACCESS_TOKEN_TTL_SECONDS * 1000).toISOString(),
  })

  await supabase.from("oauth_refresh_tokens").insert({
    token: newRefreshToken,
    client_id: params.clientId,
    user_id: params.userId,
    scope: params.scope,
    expires_at: new Date(Date.now() + REFRESH_TOKEN_TTL_MS).toISOString(),
  })

  return Response.json({
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    refresh_token: newRefreshToken,
    scope: params.scope,
  })
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.formData()

    const grantType = formString(body, "grant_type")
    const clientId = formString(body, "client_id")
    const clientSecret = formString(body, "client_secret")
    const code = formString(body, "code")
    const redirectUri = formString(body, "redirect_uri")
    const codeVerifier = formString(body, "code_verifier")
    const refreshToken = formString(body, "refresh_token")

    const supabase = await createServerSupabaseClient()

    if (grantType !== "authorization_code" && grantType !== "refresh_token") {
      return oauthError("unsupported_grant_type", 400)
    }

    if (!clientId) {
      return oauthError("invalid_request", 400, "Missing required parameters")
    }

    const { data: client, error: clientError } = await supabase
      .from("oauth_clients")
      .select("*")
      .eq("client_id", clientId)
      .eq("is_active", true)
      .single()

    if (clientError || !client) {
      return oauthError("invalid_client", 401)
    }

    // Confidential clients must authenticate on every grant, including refresh.
    if (client.client_type === "confidential" && !verifyClientSecret(clientSecret, client.client_secret)) {
      return oauthError("invalid_client", 401)
    }

    if (grantType === "authorization_code") {
      if (!code || !redirectUri || !codeVerifier) {
        return oauthError("invalid_request", 400, "Missing required parameters")
      }

      // Redeem atomically: only the request whose delete returns the row may continue.
      const { data: authCode } = await supabase
        .from("oauth_authorization_codes")
        .delete()
        .eq("code", code)
        .eq("client_id", clientId)
        .select("*")
        .maybeSingle()

      if (!authCode) {
        return oauthError("invalid_grant", 400, "Invalid authorization code")
      }

      if (new Date(authCode.expires_at) < new Date()) {
        return oauthError("invalid_grant", 400, "Authorization code expired")
      }

      if (authCode.redirect_uri !== redirectUri) {
        return oauthError("invalid_grant", 400, "Redirect URI mismatch")
      }

      const challengeHash = crypto.createHash("sha256").update(codeVerifier).digest("base64url")
      if (challengeHash !== authCode.code_challenge) {
        return oauthError("invalid_grant", 400, "Code verifier mismatch")
      }

      return issueTokens(supabase, { clientId, userId: authCode.user_id, scope: authCode.scope })
    }

    if (!refreshToken) {
      return oauthError("invalid_request", 400, "Missing required parameters")
    }

    // Rotate atomically so a refresh token can only be exchanged once.
    const { data: storedToken } = await supabase
      .from("oauth_refresh_tokens")
      .delete()
      .eq("token", refreshToken)
      .eq("client_id", clientId)
      .select("*")
      .maybeSingle()

    if (!storedToken) {
      return oauthError("invalid_grant", 400, "Invalid refresh token")
    }

    if (new Date(storedToken.expires_at) < new Date()) {
      return oauthError("invalid_grant", 400, "Refresh token expired")
    }

    return issueTokens(supabase, { clientId, userId: storedToken.user_id, scope: storedToken.scope })
  } catch (error) {
    console.error("[OAuth Token] Error:", error)
    return oauthError("server_error", 500)
  }
}
