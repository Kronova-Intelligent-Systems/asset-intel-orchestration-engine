"use server"

import { revalidatePath } from "next/cache"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import { createAdminClient } from "@/lib/supabase/admin"
import {
  getStarterPackStatus as readStarterPackStatus,
  provisionStarterPack,
  type StarterPackResult,
  type StarterPackStatus,
} from "@/lib/starter-pack/provision"

async function requireUserId() {
  const supabase = await createServerSupabaseClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return user?.id ?? null
}

export async function getStarterPackStatus(): Promise<StarterPackStatus | null> {
  const userId = await requireUserId()
  if (!userId) return null
  return readStarterPackStatus(createAdminClient(), userId)
}

export async function loadStarterPack(): Promise<
  { success: true; result: StarterPackResult } | { success: false; error: string }
> {
  const userId = await requireUserId()
  if (!userId) return { success: false, error: "You need to be signed in to load the starter pack." }

  try {
    const result = await provisionStarterPack(createAdminClient(), userId)
    revalidatePath("/ai-suite")
    revalidatePath("/ai-suite/agents")
    revalidatePath("/ai-suite/workflows")
    revalidatePath("/assets")
    return { success: true, result }
  } catch (error) {
    console.error("Starter pack provisioning failed:", error)
    return { success: false, error: error instanceof Error ? error.message : "Starter pack failed to load." }
  }
}
