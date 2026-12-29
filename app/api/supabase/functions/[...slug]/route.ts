import { type NextRequest, NextResponse } from "next/server"
import { invokeAllowedFunctionAsUser } from "@/lib/supabase/invoke-user-function"

// POST only. The function must be one of the allow-listed names (single path segment); caller
// headers and cookies are never forwarded, and the function runs as the signed-in user.
export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string[] }> }) {
  try {
    const { slug } = await params
    if (!Array.isArray(slug) || slug.length !== 1) {
      return NextResponse.json({ error: "Function is not available" }, { status: 403 })
    }

    let payload: unknown = {}
    try {
      const body = await request.text()
      payload = body ? JSON.parse(body) : {}
    } catch {
      return NextResponse.json({ error: "Invalid JSON in request body" }, { status: 400 })
    }

    return await invokeAllowedFunctionAsUser(slug[0], payload)
  } catch (error) {
    console.error("Edge Function proxy error:", error instanceof Error ? error.message : error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
