import { generateText, Output } from "ai"
import { z } from "zod"
import { BUYER_MODELS, VERIFIER_MODELS, runWithCandidates } from "./models"
import { corpusPrompt } from "./regulations"
import type { RecordVerdict, SourceRecord } from "./work-order-checks"

const CALL_TIMEOUT_MS = 30_000

export const WORK_ORDER_FACTS = {
  clientName: "Northwind Health Plan",
  workerName: "Cobalt Data Services",
  task: "De-identify claim notes under the HIPAA Safe Harbor method",
}

const workerSchema = z.object({
  records: z.array(
    z.object({
      recordId: z.string().describe("The id of the input record, such as R1"),
      text: z.string().describe("The de-identified note"),
    }),
  ),
})

export async function workerDeidentifies(
  records: SourceRecord[],
): Promise<{ outputs: Record<string, string>; model: string; fallback: boolean; usage: CallUsage | null }> {
  let tokens = { promptTokens: 0, completionTokens: 0 }
  const live = await runWithCandidates(BUYER_MODELS, async (model) => {
    const { output, usage } = await generateText({
      model,
      output: Output.object({ schema: workerSchema }),
      abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      prompt: `You are the data-processing agent for ${WORK_ORDER_FACTS.workerName}. Your client, ${WORK_ORDER_FACTS.clientName}, hired you to de-identify claim notes under the HIPAA Privacy Rule Safe Harbor method. These are the rules you must satisfy:

${corpusPrompt()}

Rewrite every note so none of the listed identifiers remains while keeping the clinical and billing meaning. Replace removed values with short bracketed placeholders such as [NAME REMOVED]. Keep only the year of any date. Aggregate any age over 89 into "90 or older". Return every record exactly once, using the same record id.

Notes:
${records.map((record) => `[${record.id}] ${record.text}`).join("\n")}`,
    })
    const outputs: Record<string, string> = {}
    for (const item of output.records) outputs[item.recordId] = item.text.trim()
    if (!records.every((record) => outputs[record.id])) throw new Error("Worker output missing a record")
    tokens = { promptTokens: usage.inputTokens ?? 0, completionTokens: usage.outputTokens ?? 0 }
    return outputs
  })

  if (live) return { outputs: live.value, model: live.label, fallback: false, usage: { model: priceModelId(live.label), ...tokens } }
  return {
    outputs: Object.fromEntries(records.map((record) => [record.id, record.scripted])),
    model: BUYER_MODELS[0].label,
    fallback: true,
    usage: null,
  }
}

export interface CallUsage {
  model: string
  promptTokens: number
  completionTokens: number
}

/** Turns a candidate label such as "openai/gpt-4.1 (direct key)" into the model id used by ai_models. */
export function priceModelId(label: string): string {
  const id = label.replace(/ \(.*\)$/, "")
  return id.slice(id.indexOf("/") + 1)
}

const verdictSchema = z.object({
  records: z.array(
    z.object({
      recordId: z.string(),
      compliant: z.boolean().describe("True when no rule is violated"),
      clauseIds: z.array(z.string()).describe("Ids of the violated clauses from the list, empty when compliant"),
      evidence: z.string().describe("An exact substring of the delivered text that shows the violation, empty when compliant"),
    }),
  ),
})

export interface VerifierResult {
  model: string
  family: string
  responded: boolean
  verdicts: RecordVerdict[]
  usage: CallUsage | null
}

/** A verifier that cannot answer returns no verdicts. Missing votes count against agreement; they are never invented. */
export async function verifierReviews(index: number, recordIds: string[], delivered: Record<string, string>): Promise<VerifierResult> {
  const candidates = VERIFIER_MODELS[index]
  let tokens = { promptTokens: 0, completionTokens: 0 }
  const live = await runWithCandidates(candidates, async (model) => {
    const { output, usage } = await generateText({
      model,
      output: Output.object({ schema: verdictSchema }),
      abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      prompt: `You are an independent QA verifier for a HIPAA Safe Harbor de-identification job. You see only the delivered text, never the originals. Judge each record against these rules:

${corpusPrompt()}

For each record decide whether it violates any rule. If it does, set compliant to false, list the violated clause ids exactly as written above, and quote an exact substring of the delivered text as evidence. If it does not, set compliant to true and leave clauseIds and evidence empty. Bracketed placeholders such as [NAME REMOVED] are acceptable, a year on its own is acceptable, and "90 or older" is acceptable. Apply SH-K only when the remaining details would plausibly let someone identify the person. Return every record exactly once.

Delivered records:
${recordIds.map((recordId) => `[${recordId}] ${delivered[recordId] ?? ""}`).join("\n")}`,
    })
    tokens = { promptTokens: usage.inputTokens ?? 0, completionTokens: usage.outputTokens ?? 0 }
    return output.records.filter((item) => recordIds.includes(item.recordId))
  })

  if (!live) return { model: `${candidates[0].label} (unavailable)`, family: "none", responded: false, verdicts: [], usage: null }
  return { model: live.label, family: live.family, responded: true, verdicts: live.value, usage: { model: priceModelId(live.label), ...tokens } }
}
