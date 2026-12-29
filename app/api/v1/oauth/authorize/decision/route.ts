/**
 * Records the user's consent decision for a pending v1 OAuth authorization request and, only on
 * approval, issues the authorization code.
 */

import { NextResponse, type NextRequest } from "next/server"
import crypto from "crypto"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import { createAdminSupabaseClient } from "@/lib/supabase/admin"

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin")
  if (!origin) return false
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host")
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

function clientRedirect(redirectUri: string, params: Record<string, string | null>) {
  const url = new URL(redirectUri)
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value)
  }
  return NextResponse.redirect(url, 303)
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "invalid_request" }, { status: 403 })
  }

  const supabase = await createServerSupabaseClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const form = await request.formData().catch(() => null)
  const requestId = form?.get("request_id")
  const decision = form?.get("decision")

  if (typeof requestId !== "string" || !/^[0-9a-fA-F-]{36}$/.test(requestId) || (decision !== "approve" && decision !== "deny")) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 })
  }

  const admin = createAdminSupabaseClient()

  // Deleting the row makes the decision single-use even under concurrent submissions.
  const { data: pending } = await admin
    .from("oauth_auth_requests")
    .delete()
    .eq("id", requestId)
    .or(`user_id.is.null,user_id.eq.${user.id}`)
    .select("*")
    .maybeSingle()

  if (!pending || new Date(pending.expires_at) < new Date()) {
    return NextResponse.json({ error: "invalid_request", error_description: "Authorization request expired" }, { status: 400 })
  }

  // The stored redirect URI must still be registered to an active client.
  const { data: client } = await admin
    .from("oauth_clients")
    .select("redirect_uris")
    .eq("client_id", pending.client_id)
    .eq("is_active", true)
    .maybeSingle()

  if (!client || !(client.redirect_uris || []).includes(pending.redirect_uri)) {
    return NextResponse.json({ error: "invalid_client" }, { status: 400 })
  }

  if (decision === "deny") {
    return clientRedirect(pending.redirect_uri, { error: "access_denied", state: pending.state })
  }

  const authCode = crypto.randomBytes(32).toString("hex")
  const { error: insertError } = await admin.from("oauth_authorization_codes").insert({
    code: authCode,
    client_id: pending.client_id,
    user_id: user.id,
    redirect_uri: pending.redirect_uri,
    scope: pending.scope,
    code_challenge: pending.code_challenge,
    code_challenge_method: pending.code_challenge_method,
    expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
  })

  if (insertError) {
    console.error("[OAuth Decision] Failed to issue authorization code:", insertError.message)
    return clientRedirect(pending.redirect_uri, { error: "server_error", state: pending.state })
  }

  return clientRedirect(pending.redirect_uri, { code: authCode, state: pending.state })
}
