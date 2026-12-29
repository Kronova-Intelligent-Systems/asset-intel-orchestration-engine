import { type NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { requireAdmin } from "@/lib/auth/require-admin"

const bodySchema = z.object({
  public_id: z.string().uuid(),
  user_id: z.string().uuid(),
})

// Admin-only maintenance task: assigns a public_id to a specific profile.
export async function POST(request: NextRequest) {
  try {
    const admin = await requireAdmin()
    if (!admin.ok) return admin.response
    const { supabase } = admin

    const parsed = bodySchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: "public_id and user_id must be valid UUIDs" }, { status: 400 })
    }
    const { public_id, user_id } = parsed.data

    const { data: existingProfile, error: checkError } = await supabase
      .from("profiles")
      .select("id")
      .eq("public_id", public_id)
      .maybeSingle()

    if (checkError) {
      console.error("Error checking for existing profile:", checkError.message)
      return NextResponse.json({ error: "Failed to check profile" }, { status: 500 })
    }

    if (existingProfile) {
      return NextResponse.json({ message: "Profile with this public_id already exists" }, { status: 409 })
    }

    const { data: userProfile, error: userProfileError } = await supabase
      .from("profiles")
      .select("id")
      .eq("id", user_id)
      .maybeSingle()

    if (userProfileError) {
      console.error("Error checking for user profile:", userProfileError.message)
      return NextResponse.json({ error: "Failed to check profile" }, { status: 500 })
    }

    const now = new Date().toISOString()

    if (userProfile) {
      const { error: updateError } = await supabase
        .from("profiles")
        .update({ public_id, public_access: true, updated_at: now })
        .eq("id", user_id)

      if (updateError) {
        console.error("Error updating profile:", updateError.message)
        return NextResponse.json({ error: "Failed to update profile" }, { status: 500 })
      }

      return NextResponse.json({ success: true, message: "Updated existing profile with new public_id", public_id })
    }

    const { error: insertError } = await supabase.from("profiles").insert({
      id: user_id,
      user_id,
      public_id,
      public_access: true,
      full_name: "Kronova User",
      created_at: now,
      updated_at: now,
    })

    if (insertError) {
      console.error("Error creating profile:", insertError.message)
      return NextResponse.json({ error: "Failed to create profile" }, { status: 500 })
    }

    return NextResponse.json({ success: true, message: "Created new profile with specified public_id", public_id })
  } catch (error) {
    console.error("Unexpected error:", error instanceof Error ? error.message : error)
    return NextResponse.json({ error: "An unexpected error occurred" }, { status: 500 })
  }
}
