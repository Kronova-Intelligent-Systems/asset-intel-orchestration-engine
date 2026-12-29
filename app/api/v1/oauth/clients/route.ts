/**
 * Kronova v1 OAuth Client Management API
 */

import type { NextRequest } from "next/server"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import { validateAPIAuth, apiError, apiSuccess } from "@/lib/auth/api-auth"
import { hashClientSecret } from "@/lib/security/oauth-secret"
import crypto from "crypto"

const SCOPE_PATTERN = /^[a-z][a-z0-9_]*:[a-z][a-z0-9_*]*$/

function isValidScopeString(scope: string): boolean {
  const scopes = scope.split(/\s+/).filter(Boolean)
  return scopes.length > 0 && scopes.length <= 20 && scopes.every((s) => SCOPE_PATTERN.test(s))
}

function isValidRedirectUri(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false
  try {
    const url = new URL(value)
    if (url.username || url.password || url.hash) return false
    if (url.protocol === "https:") return true
    return url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1")
  } catch {
    return false
  }
}

export async function GET(request: NextRequest) {
  try {
    const auth = await validateAPIAuth(request, ["read:oauth"])

    if (!auth.authenticated) {
      return apiError(auth.error || "Authentication failed", auth.status || 401)
    }

    const supabase = await createServerSupabaseClient()

    const { data, error } = await supabase
      .from("oauth_clients")
      .select("id, client_id, name, description, redirect_uris, scope, client_type, is_active, created_at")
      .eq("user_id", auth.userId!)
      .order("created_at", { ascending: false })

    if (error) {
      return apiError("Failed to fetch OAuth clients", 500)
    }

    return apiSuccess({ clients: data || [] })
  } catch (error) {
    console.error("[OAuth Clients API] Error:", error)
    return apiError("Internal server error", 500)
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await validateAPIAuth(request, ["write:oauth"])

    if (!auth.authenticated) {
      return apiError(auth.error || "Authentication failed", auth.status || 401)
    }

    const body = await request.json()
    const { name, description, redirectUris, scope = "read:assets read:agents", clientType = "public" } = body

    if (typeof name !== "string" || !name.trim() || name.length > 100) {
      return apiError("name must be a non-empty string of at most 100 characters", 400)
    }
    if (description !== undefined && description !== null && (typeof description !== "string" || description.length > 500)) {
      return apiError("description must be a string of at most 500 characters", 400)
    }
    if (!Array.isArray(redirectUris) || redirectUris.length === 0 || redirectUris.length > 10) {
      return apiError("redirectUris must contain between 1 and 10 URIs", 400)
    }
    if (!redirectUris.every(isValidRedirectUri)) {
      return apiError("Each redirect URI must be an https URL (or http on localhost) without credentials or fragments", 400)
    }
    if (clientType !== "public" && clientType !== "confidential") {
      return apiError("clientType must be 'public' or 'confidential'", 400)
    }
    if (typeof scope !== "string" || !isValidScopeString(scope)) {
      return apiError("scope must be a space-separated list of resource:action scopes", 400)
    }

    const clientId = `kronova_${crypto.randomBytes(16).toString("hex")}`
    const clientSecret = clientType === "confidential" ? crypto.randomBytes(32).toString("hex") : null

    const supabase = await createServerSupabaseClient()

    const { data, error } = await supabase
      .from("oauth_clients")
      .insert({
        client_id: clientId,
        client_secret: clientSecret ? hashClientSecret(clientSecret) : null,
        name,
        description,
        redirect_uris: redirectUris,
        scope,
        client_type: clientType,
        user_id: auth.userId,
        is_active: true,
      })
      .select("id, client_id, name, description, redirect_uris, scope, client_type, created_at")
      .single()

    if (error) {
      return apiError("Failed to create OAuth client", 500)
    }

    return apiSuccess(
      {
        ...data,
        client_secret: clientSecret, // Only returned on creation
      },
      201,
    )
  } catch (error) {
    console.error("[OAuth Clients API] Error:", error)
    return apiError("Internal server error", 500)
  }
}
