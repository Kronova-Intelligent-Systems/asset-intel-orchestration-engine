import { type NextRequest, NextResponse } from "next/server"
import { v4 as uuidv4 } from "uuid"
import { requireAdmin } from "@/lib/auth/require-admin"

// Admin-only maintenance task. State-changing, so POST only.
export async function POST(_request: NextRequest) {
  try {
    const admin = await requireAdmin()
    if (!admin.ok) return admin.response
    const { supabase } = admin

    const { data: profiles, error: profilesError } = await supabase.from("profiles").select("id").is("public_id", null)

    if (profilesError) {
      console.error("fix-profiles query error:", profilesError.message)
      return NextResponse.json({ error: "Failed to load profiles" }, { status: 500 })
    }

    const updates = []
    for (const profile of profiles || []) {
      const public_id = uuidv4()
      const { error } = await supabase
        .from("profiles")
        .update({
          public_id,
          public_access: true,
          updated_at: new Date().toISOString(),
        })
        .eq("id", profile.id)

      updates.push({ id: profile.id, public_id, success: !error })
    }

    return NextResponse.json({ fixed: updates.length, updates })
  } catch (error) {
    console.error("Unexpected error in fix-profiles API:", error instanceof Error ? error.message : error)
    return NextResponse.json({ error: "An unexpected error occurred" }, { status: 500 })
  }
}
