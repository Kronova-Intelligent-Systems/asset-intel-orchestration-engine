/**
 * Read-only CRM skills for agents, workflows and A2A callers.
 *
 * They read the user's own rows in crm_contacts and crm_deals, which the CRM
 * connectors (Salesforce, NetSuite, CRM One) populate. Every query filters on
 * ctx.userId, and embedding_vector is never selected.
 */

import type { SkillContext, SkillDefinition, SkillOutput } from "./types"
import { dbError, round } from "./data-skills"

const CONTACT_COLUMNS =
  "id, connection_id, external_id, first_name, last_name, email, phone, company, job_title, status, tags, last_contacted, created_at"
const DEAL_COLUMNS =
  "id, connection_id, contact_id, external_id, name, amount, currency, stage, probability, close_date, description, created_at"

const CONNECTOR_NOTE =
  "Reads rows already stored in crm_contacts and crm_deals. Salesforce, NetSuite and CRM One connectors currently seed sample records instead of pulling live data, so results reflect what was stored, not the live CRM."

/** Makes free text safe inside a PostgREST or() filter and an ILIKE pattern. */
function searchTerm(raw: string): string {
  return raw
    .trim()
    .replace(/[,()*"'\\]/g, " ")
    .replace(/[%_]/g, (c) => `\\${c}`)
    .replace(/\s+/g, " ")
    .slice(0, 100)
}

export const searchCrmContacts: SkillDefinition = {
  id: "search_crm_contacts",
  name: "Search CRM contacts",
  description:
    "Search the user's CRM contacts by name, email or company, and filter by status or tag. Returns up to 50 contacts with contact details and last-contacted date. Read-only.",
  category: "CRM",
  tags: ["crm", "contacts", "salesforce", "netsuite", "crm-one"],
  status: "live",
  mutates: false,
  dataSources: ["crm_contacts"],
  limitations: CONNECTOR_NOTE,
  examples: ['{"query":"acme","status":"active","limit":10}'],
  inputSchema: {
    type: "object",
    required: [],
    properties: {
      query: { type: "string", maxLength: 100, description: "Matches first name, last name, email or company" },
      company: { type: "string", maxLength: 100, description: "Company name contains this text" },
      status: { type: "string", maxLength: 50, description: "Exact contact status, for example active or lead" },
      tag: { type: "string", maxLength: 50, description: "Contact has this tag" },
      not_contacted_days: {
        type: "integer",
        minimum: 1,
        maximum: 3650,
        description: "Only contacts not contacted in at least this many days, or never contacted",
      },
      limit: { type: "integer", minimum: 1, maximum: 50, default: 10 },
    },
  },
  async run(input: Record<string, any>, ctx: SkillContext): Promise<SkillOutput> {
    let query = ctx.supabase
      .from("crm_contacts")
      .select(CONTACT_COLUMNS, { count: "exact" })
      .eq("user_id", ctx.userId)
      .order("last_contacted", { ascending: false, nullsFirst: false })
      .limit(input.limit ?? 10)

    const text = typeof input.query === "string" ? searchTerm(input.query) : ""
    if (text) {
      query = query.or(
        ["first_name", "last_name", "email", "company"].map((column) => `${column}.ilike.%${text}%`).join(","),
      )
    }
    const company = typeof input.company === "string" ? searchTerm(input.company) : ""
    if (company) query = query.ilike("company", `%${company}%`)
    if (typeof input.status === "string" && input.status) query = query.eq("status", input.status)
    if (typeof input.tag === "string" && input.tag) query = query.contains("tags", [input.tag])
    if (typeof input.not_contacted_days === "number") {
      const cutoff = new Date(Date.now() - input.not_contacted_days * 86_400_000).toISOString()
      query = query.or(`last_contacted.is.null,last_contacted.lt.${cutoff}`)
    }

    const { data, count, error } = await query
    if (error) throw dbError("Failed to search CRM contacts", error)

    const contacts = data ?? []
    const total = count ?? contacts.length
    return {
      summary:
        total === 0
          ? "No CRM contacts matched. If you have not connected a CRM, there is nothing to search yet."
          : `Found ${total} matching contact${total === 1 ? "" : "s"}${total > contacts.length ? `, showing ${contacts.length}` : ""}.`,
      data: { total, returned: contacts.length, contacts },
      warnings: total === 0 ? undefined : [CONNECTOR_NOTE],
      dataSources: ["crm_contacts"],
    }
  },
}

export const getCrmDeals: SkillDefinition = {
  id: "get_crm_deals",
  name: "Get CRM deals",
  description:
    "List the user's CRM deals, filterable by stage, minimum amount or contact, with total and probability-weighted pipeline value. Read-only.",
  category: "CRM",
  tags: ["crm", "deals", "pipeline", "salesforce", "netsuite", "crm-one"],
  status: "live",
  mutates: false,
  dataSources: ["crm_deals"],
  limitations: CONNECTOR_NOTE,
  examples: ['{"stage":"negotiation","min_amount":10000}'],
  inputSchema: {
    type: "object",
    required: [],
    properties: {
      stage: { type: "string", maxLength: 50, description: "Exact deal stage" },
      min_amount: { type: "number", minimum: 0, description: "Only deals at or above this amount" },
      contact_id: { type: "string", maxLength: 64, description: "Only deals for this contact id" },
      closing_within_days: { type: "integer", minimum: 1, maximum: 3650, description: "Only deals closing within this many days" },
      limit: { type: "integer", minimum: 1, maximum: 50, default: 20 },
    },
  },
  async run(input: Record<string, any>, ctx: SkillContext): Promise<SkillOutput> {
    let query = ctx.supabase
      .from("crm_deals")
      .select(DEAL_COLUMNS, { count: "exact" })
      .eq("user_id", ctx.userId)
      .order("amount", { ascending: false, nullsFirst: false })
      .limit(input.limit ?? 20)

    if (typeof input.stage === "string" && input.stage) query = query.eq("stage", input.stage)
    if (typeof input.min_amount === "number") query = query.gte("amount", input.min_amount)
    if (typeof input.contact_id === "string" && input.contact_id) query = query.eq("contact_id", input.contact_id)
    if (typeof input.closing_within_days === "number") {
      const now = new Date()
      const limit = new Date(now.getTime() + input.closing_within_days * 86_400_000)
      query = query.gte("close_date", now.toISOString().slice(0, 10)).lte("close_date", limit.toISOString().slice(0, 10))
    }

    const { data, count, error } = await query
    if (error) throw dbError("Failed to read CRM deals", error)

    const deals = data ?? []
    const currencies = new Set(deals.map((d: any) => d.currency || "USD"))
    const warnings: string[] = []
    if (currencies.size > 1) {
      warnings.push(`Deals use ${[...currencies].join(", ")}; totals add raw amounts without currency conversion.`)
    }

    const total = deals.reduce((sum: number, d: any) => sum + (Number(d.amount) || 0), 0)
    const weighted = deals.reduce((sum: number, d: any) => {
      const probability = Number(d.probability)
      const percent = Number.isFinite(probability) ? Math.min(Math.max(probability, 0), 100) : 0
      return sum + ((Number(d.amount) || 0) * percent) / 100
    }, 0)
    const withoutProbability = deals.filter((d: any) => d.probability === null || d.probability === undefined).length
    if (withoutProbability > 0) warnings.push(`${withoutProbability} deal(s) have no probability and count as 0 in the weighted value.`)

    if (!deals.length && !count) {
      return {
        summary: "No CRM deals matched. If you have not connected a CRM, there is nothing to read yet.",
        data: { total: 0, returned: 0, deals: [] },
        dataSources: ["crm_deals"],
      }
    }

    return {
      summary: `${count ?? deals.length} deal${(count ?? deals.length) === 1 ? "" : "s"} matched; the ${deals.length} returned total ${round(total)} with a weighted value of ${round(weighted)}.`,
      data: {
        total: count ?? deals.length,
        returned: deals.length,
        returned_amount: round(total),
        returned_weighted_amount: round(weighted),
        deals,
      },
      warnings: [CONNECTOR_NOTE, ...warnings],
      dataSources: ["crm_deals"],
    }
  },
}

export const crmSkills: SkillDefinition[] = [searchCrmContacts, getCrmDeals]
