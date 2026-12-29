import { type NextRequest, NextResponse } from "next/server"
import { validateDualAuth } from "@/lib/auth/dual-auth"
import { uploadVoiceAudio } from "@/lib/voice/voice-storage"

const MAX_AUDIO_BYTES = 25 * 1024 * 1024
const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

export async function POST(request: NextRequest) {
  try {
    const authResult = await validateDualAuth(request)
    if (!authResult.authenticated || !authResult.userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const declaredLength = Number(request.headers.get("content-length") ?? 0)
    if (declaredLength > MAX_AUDIO_BYTES + 1024 * 1024) {
      return NextResponse.json({ error: "Audio file is too large" }, { status: 413 })
    }

    const formData = await request.formData()
    const audioFile = formData.get("audio")
    const sessionId = formData.get("sessionId")

    if (!(audioFile instanceof File) || typeof sessionId !== "string") {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 })
    }

    if (!SESSION_ID_PATTERN.test(sessionId)) {
      return NextResponse.json({ error: "Invalid sessionId" }, { status: 400 })
    }

    if (!audioFile.type.startsWith("audio/")) {
      return NextResponse.json({ error: "Only audio files are accepted" }, { status: 415 })
    }

    if (audioFile.size === 0 || audioFile.size > MAX_AUDIO_BYTES) {
      return NextResponse.json({ error: "Audio file must be between 1 byte and 25 MB" }, { status: 413 })
    }

    const audioBlob = new Blob([await audioFile.arrayBuffer()], { type: audioFile.type })
    const result = await uploadVoiceAudio(audioBlob, authResult.userId, sessionId)

    return NextResponse.json({
      success: true,
      filePath: result.filePath,
      publicUrl: result.publicUrl,
      signedUrl: result.signedUrl,
    })
  } catch (error) {
    console.error("[Voice Upload API] Error:", error)
    return NextResponse.json({ error: "Failed to upload audio" }, { status: 500 })
  }
}
