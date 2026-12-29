import { type NextRequest, NextResponse } from "next/server"
import { requireAdmin } from "@/lib/auth/require-admin"

// Admin-only diagnostic lookup.
export async function GET(request: NextRequest) {
  const admin = await requireAdmin()
  if (!admin.ok) return admin.response
  const { supabase } = admin

  const searchParams = request.nextUrl.searchParams
  const public_id = searchParams.get("public_id")
  const user_id = searchParams.get("user_id")

  if (!public_id && !user_id) {
    return NextResponse.json({ error: "No public_id or user_id provided" }, { status: 400 })
  }

  try {
    let query = supabase.from("profiles").select("*")

    if (public_id) {
      query = query.eq("public_id", public_id)
    } else if (user_id) {
      query = query.eq("id", user_id)
    }

    const { data, error } = await query.maybeSingle()

    if (error) {
      console.error("Error fetching profile:", error.message)
      return NextResponse.json({ error: "Failed to fetch profile" }, { status: 500 })
    }

    return NextResponse.json({ profile: data || null })
  } catch (error) {
    console.error("Unexpected error in debug-profile API:", error instanceof Error ? error.message : error)
    return NextResponse.json({ error: "An unexpected error occurred" }, { status: 500 })
  }
}
