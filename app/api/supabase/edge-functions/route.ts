import { type NextRequest, NextResponse } from "next/server"
import { invokeAllowedFunctionAsUser } from "@/lib/supabase/invoke-user-function"

// GET - List available Edge Functions
export async function GET() {
  return NextResponse.json({
    success: true,
    functions: [
      {
        name: "process-database-embeddings",
        description: "Process database embeddings for AI operations",
        methods: ["POST"],
        endpoint: "/api/supabase/functions/process-database-embeddings",
      },
    ],
    usage: {
      description: "Use /api/supabase/functions/[function-name] to invoke specific Edge Functions",
      example: "POST /api/supabase/functions/process-database-embeddings",
    },
  })
}

// POST - Generic function invoker (alternative interface). Allow-listed functions only.
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null)
    if (!body || typeof body.functionName !== "string") {
      return NextResponse.json({ error: "functionName is required" }, { status: 400 })
    }

    const response = await invokeAllowedFunctionAsUser(body.functionName, body.payload)
    if (!response.ok) return response

    const data = await response.json()
    return NextResponse.json({
      success: true,
      data,
      functionName: body.functionName,
      invokedAt: new Date().toISOString(),
    })
  } catch (error) {
    console.error("Generic function invoker error:", error instanceof Error ? error.message : error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
