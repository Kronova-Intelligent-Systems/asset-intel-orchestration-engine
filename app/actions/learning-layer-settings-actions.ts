"use server"

import { revalidatePath } from "next/cache"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import {
  DEFAULT_LEARNING_SETTINGS,
  LEARNING_SETTINGS_TYPE,
  normalizeLearningSettings,
  type LearningLayerSettings,
} from "@/lib/ai/learning-layer-settings"

export interface LearningEntrySummary {
  id: string
  name: string
  execution_type: string
  execution_name: string | null
  success_score: number | null
  quality_rating: number | null
  tags: string[] | null
  created_at: string
}

async function getSessionClient() {
  const supabase = await createServerSupabaseClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return { supabase, user }
}

export async function getLearningLayerSettings(): Promise<LearningLayerSettings> {
  const { supabase, user } = await getSessionClient()
  if (!user) return DEFAULT_LEARNING_SETTINGS

  const { data, error } = await supabase
    .from("user_settings")
    .select("settings")
    .eq("user_id", user.id)
    .eq("settings_type", LEARNING_SETTINGS_TYPE)
    .maybeSingle()

  if (error) {
    console.error("Error fetching learning layer settings:", error)
    return DEFAULT_LEARNING_SETTINGS
  }

  return normalizeLearningSettings(data?.settings)
}

export async function saveLearningLayerSettings(
  input: unknown,
): Promise<{ success: boolean; settings?: LearningLayerSettings; error?: string }> {
  const { supabase, user } = await getSessionClient()
  if (!user) return { success: false, error: "Unauthorized" }

  const settings = normalizeLearningSettings(input)

  const { error } = await supabase
    .from("user_settings")
    .upsert(
      {
        user_id: user.id,
        settings_type: LEARNING_SETTINGS_TYPE,
        settings,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,settings_type" },
    )

  if (error) {
    console.error("Error saving learning layer settings:", error)
    return { success: false, error: "Failed to save learning layer settings" }
  }

  revalidatePath("/ai-suite/embeddings")
  return { success: true, settings }
}

export async function listLearningEntries(
  limit = 10,
): Promise<{ success: boolean; data?: LearningEntrySummary[]; error?: string }> {
  const { supabase, user } = await getSessionClient()
  if (!user) return { success: false, error: "Unauthorized" }

  const { data, error } = await supabase
    .from("asset_intelligence_learning")
    .select("id, name, execution_type, execution_name, success_score, quality_rating, tags, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(Math.floor(limit), 1), 50))

  if (error) {
    console.error("Error listing learning entries:", error)
    return { success: false, error: "Failed to load learning entries" }
  }

  return { success: true, data: data as LearningEntrySummary[] }
}

export async function deleteLearningEntry(id: string): Promise<{ success: boolean; error?: string }> {
  const { supabase, user } = await getSessionClient()
  if (!user) return { success: false, error: "Unauthorized" }

  const { error } = await supabase.from("asset_intelligence_learning").delete().eq("id", id).eq("user_id", user.id)

  if (error) {
    console.error("Error deleting learning entry:", error)
    return { success: false, error: "Failed to delete entry" }
  }

  revalidatePath("/ai-suite/embeddings")
  return { success: true }
}

/** Deletes this user's entries older than their configured retention window. */
export async function applyLearningRetention(): Promise<{ success: boolean; deleted?: number; error?: string }> {
  const { supabase, user } = await getSessionClient()
  if (!user) return { success: false, error: "Unauthorized" }

  const settings = await getLearningLayerSettings()
  if (settings.retentionDays <= 0) {
    return { success: false, error: "Retention is set to keep everything. Choose a number of days first." }
  }

  const cutoff = new Date(Date.now() - settings.retentionDays * 24 * 60 * 60 * 1000).toISOString()

  const { error, count } = await supabase
    .from("asset_intelligence_learning")
    .delete({ count: "exact" })
    .eq("user_id", user.id)
    .lt("created_at", cutoff)

  if (error) {
    console.error("Error applying learning retention:", error)
    return { success: false, error: "Failed to apply retention" }
  }

  revalidatePath("/ai-suite/embeddings")
  return { success: true, deleted: count ?? 0 }
}
