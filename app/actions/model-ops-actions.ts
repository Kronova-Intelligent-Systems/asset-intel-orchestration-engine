"use server"

import { revalidatePath } from "next/cache"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import { isModelOpsAdmin, opsDb } from "@/lib/model-ops/db"
import { applyRun, createRun } from "@/lib/model-ops/executor"
import type { RunRecord } from "@/lib/model-ops/types"

type ModelOpsResponse<T> = { success: true; data: T } | { success: false; error: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function requireAdminUserId(): Promise<string | null> {
  const supabase = await createServerSupabaseClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return user && isModelOpsAdmin(user.id) ? user.id : null
}

export async function listModelOpsRuns(): Promise<ModelOpsResponse<RunRecord[]>> {
  if (!(await requireAdminUserId())) return { success: false, error: "Model ops is restricted to platform administrators." }
  const { data, error } = await opsDb().from("model_ops_runs").select("*").order("created_at", { ascending: false }).limit(10)
  if (error) return { success: false, error: "Could not load model ops runs." }
  return { success: true, data: (data ?? []) as RunRecord[] }
}

export async function startModelOpsRun(autoApply: boolean): Promise<ModelOpsResponse<RunRecord>> {
  const userId = await requireAdminUserId()
  if (!userId) return { success: false, error: "Model ops is restricted to platform administrators." }

  try {
    const created = await createRun("api", userId)
    if (!autoApply) return { success: true, data: created }
    const { run, refused } = await applyRun(created.id, { mode: "auto" })
    if (refused) return { success: false, error: refused }
    revalidatePath("/ai-suite/workflows")
    return { success: true, data: run }
  } catch (error) {
    console.error("Model ops run failed:", error)
    return { success: false, error: "Model ops run failed. Check the server logs for details." }
  }
}

export async function approveModelOpsActions(runId: string, actionIds: string[]): Promise<ModelOpsResponse<RunRecord>> {
  if (!(await requireAdminUserId())) return { success: false, error: "Model ops is restricted to platform administrators." }
  if (!UUID.test(runId)) return { success: false, error: "Invalid run id." }
  if (!Array.isArray(actionIds) || actionIds.length === 0 || !actionIds.every((id) => typeof id === "string")) {
    return { success: false, error: "Select at least one action to approve." }
  }

  try {
    const { run, refused } = await applyRun(runId, { mode: "approved", actionIds })
    if (refused) return { success: false, error: refused }
    revalidatePath("/ai-suite/workflows")
    return { success: true, data: run }
  } catch (error) {
    console.error("Model ops approval failed:", error)
    return { success: false, error: "Approval failed. Check the server logs for details." }
  }
}
