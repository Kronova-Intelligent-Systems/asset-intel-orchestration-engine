/**
 * Kronova Supabase Edge Function: OAuth Token Introspection
 * RFC 7662 compliant token introspection
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { Deno } from "https://deno.land/std@0.168.0/runtime.ts"

// Introspection is server-to-server only, so no cross-origin access is granted.
const corsHeaders = {}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    const supabase = createClient(supabaseUrl, supabaseKey)

    const formData = await req.formData()
    const token = formData.get("token") as string
    const tokenTypeHint = formData.get("token_type_hint") as string

    // RFC 7662: the caller must authenticate as a confidential client before learning anything.
    const callerId = String(formData.get("client_id") ?? "")
    const callerSecret = String(formData.get("client_secret") ?? "")
    const { data: caller } = callerId
      ? await supabase
          .from("oauth_clients")
          .select("client_secret")
          .eq("client_id", callerId)
          .eq("client_type", "confidential")
          .eq("is_active", true)
          .maybeSingle()
      : { data: null }

    const sha256 = async (value: string) =>
      Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("")
    const providedHash = `sha256:${await sha256(callerSecret)}`
    const storedSecret: string = caller?.client_secret ?? ""
    const storedHash = storedSecret.startsWith("sha256:") ? storedSecret : `sha256:${await sha256(storedSecret)}`

    let diff = providedHash.length ^ storedHash.length
    for (let i = 0; i < Math.min(providedHash.length, storedHash.length); i++) {
      diff |= providedHash.charCodeAt(i) ^ storedHash.charCodeAt(i)
    }
    if (!caller || !callerSecret || diff !== 0) {
      return new Response(JSON.stringify({ error: "invalid_client" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      })
    }

    if (!token) {
      return new Response(JSON.stringify({ active: false }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      })
    }

    // Check access tokens first (or if hinted)
    if (!tokenTypeHint || tokenTypeHint === "access_token") {
      const { data: accessToken } = await supabase
        .from("oauth_access_tokens")
        .select("*, oauth_clients(name)")
        .eq("token", token)
        .single()

      if (accessToken) {
        const isActive = new Date(accessToken.expires_at) > new Date()

        return new Response(
          JSON.stringify({
            active: isActive,
            scope: accessToken.scope,
            client_id: accessToken.client_id,
            username: accessToken.user_id,
            token_type: "Bearer",
            exp: Math.floor(new Date(accessToken.expires_at).getTime() / 1000),
            iat: Math.floor(new Date(accessToken.created_at).getTime() / 1000),
            sub: accessToken.user_id,
          }),
          {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        )
      }
    }

    // Check refresh tokens
    if (!tokenTypeHint || tokenTypeHint === "refresh_token") {
      const { data: refreshToken } = await supabase.from("oauth_refresh_tokens").select("*").eq("token", token).single()

      if (refreshToken) {
        const isActive = new Date(refreshToken.expires_at) > new Date()

        return new Response(
          JSON.stringify({
            active: isActive,
            scope: refreshToken.scope,
            client_id: refreshToken.client_id,
            token_type: "refresh_token",
            exp: Math.floor(new Date(refreshToken.expires_at).getTime() / 1000),
            sub: refreshToken.user_id,
          }),
          {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        )
      }
    }

    return new Response(JSON.stringify({ active: false }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
  } catch (error) {
    console.error("[oauth-introspect] Error:", error)

    return new Response(JSON.stringify({ active: false }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
  }
})
