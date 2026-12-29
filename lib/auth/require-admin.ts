import { NextResponse } from "next/server"
import type { SupabaseClient, User } from "@supabase/supabase-js"
import { createServerSupabaseClient } from "@/lib/supabase/server"

type AdminCheck =
  | { ok: true; user: User; supabase: SupabaseClient }
  | { ok: false; response: NextResponse }

/** Requires a signed-in user whose profile has `is_admin = true`. */
export async function requireAdmin(): Promise<AdminCheck> {
  const supabase = await createServerSupabaseClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) }
  }

  const { data: profile } = await supabase.from("profiles").select("is_admin").eq("id", user.id).maybeSingle()

  if (!profile?.is_admin) {
    return { ok: false, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) }
  }

  return { ok: true, user, supabase }
}

export async function isAdminUser(): Promise<boolean> {
  const result = await requireAdmin()
  return result.ok
}
