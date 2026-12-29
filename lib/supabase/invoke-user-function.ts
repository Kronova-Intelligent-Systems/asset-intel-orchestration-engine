import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { createServerSupabaseClient } from "@/lib/supabase/server"

// Only functions that enforce caller identity and ownership themselves may be proxied.
const ALLOWED_FUNCTIONS = new Set(["process-database-embeddings"])

export function isAllowedFunction(name: unknown): name is string {
  return typeof name === "string" && ALLOWED_FUNCTIONS.has(name)
}

/**
 * Invokes an allow-listed Edge Function with the signed-in user's own access token, never the
 * service-role key, so the function sees the real caller and can authorize against it.
 */
export async function invokeAllowedFunctionAsUser(functionName: unknown, payload: unknown): Promise<NextResponse> {
  if (!isAllowedFunction(functionName)) {
    return NextResponse.json({ error: "Function is not available" }, { status: 403 })
  }

  const supabase = await createServerSupabaseClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 })
  }

  const {
    data: { session },
  } = await supabase.auth.getSession()

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!session?.access_token || !url || !anonKey) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 })
  }

  const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } })

  const { data, error } = await client.functions.invoke(functionName, {
    body: payload ?? {},
    headers: { Authorization: `Bearer ${session.access_token}` },
  })

  if (error) {
    console.error(`Error invoking function ${functionName}:`, error.message)
    return NextResponse.json({ error: "Function invocation failed" }, { status: 502 })
  }

  return NextResponse.json(data)
}
