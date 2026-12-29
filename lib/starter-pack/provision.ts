import type { createAdminClient } from "@/lib/supabase/admin"
import {
  STARTER_AGENT_TEMPLATE_IDS,
  STARTER_PACK_SETTINGS_TYPE,
  STARTER_PACK_VERSION,
  STARTER_WORKFLOWS,
} from "./definitions"
import { STARTER_ASSETS } from "./assets"

type AdminClient = ReturnType<typeof createAdminClient>

// Stored in user_settings so deleted items are not silently recreated on the next run.
interface StarterPackLedger {
  version: number
  agents: Record<string, string>
  workflows: Record<string, string>
  assets: Record<string, string>
}

export interface StarterPackResult {
  status: "provisioned" | "already_provisioned" | "partial"
  agentsCreated: number
  workflowsCreated: number
  assetsCreated: number
  missingTemplates: string[]
}

export interface StarterPackStatus {
  provisioned: boolean
  version: number
  agents: number
  workflows: number
  assets: number
}

const emptyLedger = (): StarterPackLedger => ({ version: 0, agents: {}, workflows: {}, assets: {} })

// assets.asset_id is unique across all users, so the user id keeps each copy distinct.
const starterAssetId = (key: string, userId: string) => `STARTER-${key.toUpperCase()}-${userId.slice(0, 8).toLowerCase()}`

async function loadLedger(admin: AdminClient, userId: string) {
  const { data, error } = await admin
    .from("user_settings")
    .select("id, settings")
    .eq("user_id", userId)
    .eq("settings_type", STARTER_PACK_SETTINGS_TYPE)
    .maybeSingle()

  if (error) throw new Error(`Could not read starter pack state: ${error.message}`)

  const stored = (data?.settings ?? {}) as Partial<StarterPackLedger>
  const ledger: StarterPackLedger = {
    version: stored.version ?? 0,
    agents: stored.agents ?? {},
    workflows: stored.workflows ?? {},
    assets: stored.assets ?? {},
  }
  return { rowId: (data?.id as string | undefined) ?? null, ledger }
}

export async function getStarterPackStatus(admin: AdminClient, userId: string): Promise<StarterPackStatus> {
  const { ledger } = await loadLedger(admin, userId)
  return {
    provisioned: ledger.version >= STARTER_PACK_VERSION,
    version: ledger.version,
    agents: Object.keys(ledger.agents).length,
    workflows: Object.keys(ledger.workflows).length,
    assets: Object.keys(ledger.assets).length,
  }
}

export async function provisionStarterPack(admin: AdminClient, userId: string): Promise<StarterPackResult> {
  if (!userId) throw new Error("A user id is required to provision the starter pack")

  const { rowId, ledger } = await loadLedger(admin, userId)

  if (ledger.version >= STARTER_PACK_VERSION) {
    return { status: "already_provisioned", agentsCreated: 0, workflowsCreated: 0, assetsCreated: 0, missingTemplates: [] }
  }

  const missingFromLedger = STARTER_AGENT_TEMPLATE_IDS.filter((id) => !ledger.agents[id])

  const missingTemplates: string[] = []
  let agentsCreated = 0

  if (missingFromLedger.length > 0) {
    const { data: templates, error: templateError } = await admin
      .from("system_agent_templates")
      .select("template_id, name, description, system_prompt, tools, parameters, category")
      .in("template_id", missingFromLedger)
      .eq("is_active", true)

    if (templateError) throw new Error(`Could not read agent templates: ${templateError.message}`)

    // Adopt agents the user already has from a template instead of duplicating them.
    const { data: existing, error: existingError } = await admin
      .from("ai_agents")
      .select("id, template_id")
      .eq("user_id", userId)
      .in("template_id", missingFromLedger)

    if (existingError) throw new Error(`Could not read existing agents: ${existingError.message}`)

    for (const row of existing ?? []) {
      if (row.template_id) ledger.agents[row.template_id] = row.id
    }

    const toInsert = (templates ?? []).filter((t) => !ledger.agents[t.template_id])
    const found = new Set((templates ?? []).map((t) => t.template_id))
    for (const id of missingFromLedger) {
      if (!found.has(id) && !ledger.agents[id]) missingTemplates.push(id)
    }

    if (toInsert.length > 0) {
      const rows = toInsert.map((t) => {
        const parameters = (t.parameters ?? {}) as Record<string, unknown>
        return {
          id: crypto.randomUUID(),
          user_id: userId,
          template_id: t.template_id,
          name: t.name,
          description: t.description,
          system_prompt: t.system_prompt,
          tools: t.tools,
          parameters: t.parameters,
          category: t.category,
          temperature: typeof parameters.temperature === "number" ? parameters.temperature : null,
          max_tokens: typeof parameters.max_tokens === "number" ? parameters.max_tokens : null,
          is_active: true,
        }
      })

      const { data: inserted, error: insertError } = await admin.from("ai_agents").insert(rows).select("id, template_id")
      if (insertError) throw new Error(`Could not create starter agents: ${insertError.message}`)

      for (const row of inserted ?? []) {
        if (row.template_id) ledger.agents[row.template_id] = row.id
      }
      agentsCreated = inserted?.length ?? 0
    }
  }

  let workflowsCreated = 0

  for (const workflow of STARTER_WORKFLOWS) {
    if (ledger.workflows[workflow.key]) continue

    const agentIds = workflow.steps.map((step) => ledger.agents[step.agentTemplateId])
    if (agentIds.some((id) => !id)) continue

    const { data: sameName } = await admin
      .from("ai_workflows")
      .select("id")
      .eq("user_id", userId)
      .eq("name", workflow.name)
      .limit(1)
      .maybeSingle()

    if (sameName) {
      ledger.workflows[workflow.key] = sameName.id
      continue
    }

    const steps = workflow.steps.map((step) => ({
      id: step.id,
      name: step.name,
      description: step.description,
      type: "agent",
      config: {
        agent_id: ledger.agents[step.agentTemplateId],
        query: step.query,
        max_iterations: 3,
        timeout_ms: 30000,
      },
      next_steps: step.next,
    }))

    const { data: inserted, error: workflowError } = await admin
      .from("ai_workflows")
      .insert({
        id: crypto.randomUUID(),
        user_id: userId,
        name: workflow.name,
        description: workflow.description,
        steps,
        trigger_type: workflow.triggerType,
        trigger_config: {},
        is_active: true,
      })
      .select("id")
      .single()

    if (workflowError) throw new Error(`Could not create starter workflow "${workflow.name}": ${workflowError.message}`)

    ledger.workflows[workflow.key] = inserted.id
    workflowsCreated++
  }

  let assetsCreated = 0
  const missingAssets = STARTER_ASSETS.filter((asset) => !ledger.assets[asset.key])

  if (missingAssets.length > 0) {
    // Adopt rows from an earlier partial run instead of colliding with the unique asset_id.
    const { data: existingAssets, error: existingAssetsError } = await admin
      .from("assets")
      .select("id, asset_id")
      .eq("user_id", userId)
      .in(
        "asset_id",
        missingAssets.map((asset) => starterAssetId(asset.key, userId)),
      )

    if (existingAssetsError) throw new Error(`Could not read existing assets: ${existingAssetsError.message}`)

    const existingByAssetId = new Map((existingAssets ?? []).map((row) => [row.asset_id, row.id]))
    const toCreate = []

    for (const asset of missingAssets) {
      const existingId = existingByAssetId.get(starterAssetId(asset.key, userId))
      if (existingId) ledger.assets[asset.key] = existingId
      else toCreate.push(asset)
    }

    if (toCreate.length > 0) {
      const rows = toCreate.map((asset) => ({
        id: crypto.randomUUID(),
        user_id: userId,
        asset_id: starterAssetId(asset.key, userId),
        name: asset.name,
        description: asset.description,
        asset_type: asset.assetType,
        category: asset.category,
        asset_class: asset.assetClass,
        status: "active",
        currency: asset.currency,
        quantity: asset.quantity ?? null,
        purchase_cost: asset.purchaseCost ?? null,
        current_value: asset.currentValue,
        purchase_date: asset.purchaseDate ?? null,
        depreciation_rate: asset.depreciationRate ?? 0,
        risk_score: asset.riskScore ?? null,
        identifiers: asset.identifiers,
        financial_data: asset.financialData,
        specifications: asset.specifications ?? {},
        compliance_data: asset.complianceData ?? {},
        maintenance_schedule: asset.maintenanceSchedule ?? {},
        metadata: { starter_pack: true, sample_data: true, starter_key: asset.key },
      }))

      const { data: inserted, error: assetError } = await admin.from("assets").insert(rows as never).select("id, asset_id")
      if (assetError) throw new Error(`Could not create starter assets: ${assetError.message}`)

      const keyByAssetId = new Map(toCreate.map((asset) => [starterAssetId(asset.key, userId), asset.key]))
      for (const row of inserted ?? []) {
        const key = keyByAssetId.get(row.asset_id)
        if (key) ledger.assets[key] = row.id
      }
      assetsCreated = inserted?.length ?? 0
    }
  }

  const complete =
    STARTER_AGENT_TEMPLATE_IDS.every((id) => ledger.agents[id]) &&
    STARTER_WORKFLOWS.every((workflow) => ledger.workflows[workflow.key]) &&
    STARTER_ASSETS.every((asset) => ledger.assets[asset.key])

  // Only mark the version done when everything resolved, so a template that appears later is picked up.
  ledger.version = complete ? STARTER_PACK_VERSION : ledger.version

  const settings = { ...ledger }
  const { error: saveError } = rowId
    ? await admin.from("user_settings").update({ settings, updated_at: new Date().toISOString() }).eq("id", rowId)
    : await admin.from("user_settings").insert({
        id: crypto.randomUUID(),
        user_id: userId,
        settings_type: STARTER_PACK_SETTINGS_TYPE,
        settings,
      })

  if (saveError) throw new Error(`Could not save starter pack state: ${saveError.message}`)

  return {
    status: complete ? "provisioned" : "partial",
    agentsCreated,
    workflowsCreated,
    assetsCreated,
    missingTemplates,
  }
}
