import { createServerSupabaseClient } from "@/lib/supabase/server"
import { type NextRequest, NextResponse } from "next/server"

export async function GET(request: NextRequest) {
  const public_id = request.nextUrl.searchParams.get("public_id")

  if (!public_id) {
    return NextResponse.json({ exists: false, error: "No public_id provided" }, { status: 400 })
  }

  try {
    const supabase = await createServerSupabaseClient()

    const { data, error } = await supabase.from("profiles").select("id").eq("public_id", public_id).maybeSingle()

    if (error) {
      console.error("Error checking profile existence:", error.message)
      return NextResponse.json({ exists: false, error: "Lookup failed" }, { status: 500 })
    }

    return NextResponse.json({ exists: !!data })
  } catch (error) {
    console.error("Unexpected error in check-profile API:", error instanceof Error ? error.message : error)
    return NextResponse.json({ exists: false, error: "An unexpected error occurred" }, { status: 500 })
  }
}
