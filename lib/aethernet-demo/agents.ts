import { generateText, Output } from "ai"
import { z } from "zod"
import { BUYER_MODELS, SUPPLIER_MODELS, runWithCandidates, type ModelCandidate } from "./models"
import { priceModelId, type CallUsage } from "./work-order-agents"

export const SCENARIO_FACTS = {
  buyerName: "Meridian Aerospace",
  supplierName: "Helix Precision",
  item: "Ti-6Al-4V actuator housings (AS9100 certified)",
  quantity: 2400,
  ceilingUsd: 2_000_000,
  maxUnitUsd: 833,
}

/** The supplier's private walk-away price. The buyer agent is never told it. */
const SUPPLIER_FLOOR_USD = 790

/** The buyer may counter this many times; its last turn is accept or walk away. */
export const MAX_BUYER_TURNS = 3

const CALL_TIMEOUT_MS = 25_000

interface AgentOutput<T> {
  value: T
  model: string
  fallback: boolean
  usage: CallUsage | null
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const usd = (value: number) => `$${value.toLocaleString("en-US")}`

interface UsageReport {
  inputTokens?: number
  outputTokens?: number
}

/** Runs a model call across the candidate list and keeps the token usage of the call that answered. */
async function callAgent<T>(
  candidates: ModelCandidate[],
  run: (model: ModelCandidate["model"]) => Promise<{ value: T; usage: UsageReport }>,
): Promise<{ value: T; model: string; usage: CallUsage } | null> {
  const live = await runWithCandidates(candidates, run)
  if (!live) return null
  return {
    value: live.value.value,
    model: live.label,
    usage: {
      model: priceModelId(live.label),
      promptTokens: live.value.usage.inputTokens ?? 0,
      completionTokens: live.value.usage.outputTokens ?? 0,
    },
  }
}

const rfqSchema = z.object({
  targetUnitPriceUsd: z.number().describe("Opening unit price in USD"),
  deliveryDays: z.number().describe("Required delivery window in days"),
  message: z.string().describe("Message to the supplier agent, under 45 words"),
})

export async function buyerDraftsRfq(): Promise<AgentOutput<{ targetUnitPriceUsd: number; deliveryDays: number; message: string }>> {
  const { buyerName, supplierName, item, quantity, ceilingUsd } = SCENARIO_FACTS
  const live = await callAgent(BUYER_MODELS, async (model) => {
    const { output, usage } = await generateText({
      model,
      output: Output.object({ schema: rfqSchema }),
      abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      prompt: `You are the procurement agent for ${buyerName}. Draft an opening request for quotation to the supplier agent at ${supplierName} for ${quantity} units of ${item}. Your human principal set a hard ceiling of $${ceilingUsd.toLocaleString("en-US")} for the whole order. Open with a unit price between 760 and 800 USD and a delivery window between 14 and 30 days. Be concise and professional.`,
    })
    return {
      value: {
        targetUnitPriceUsd: Math.round(clamp(output.targetUnitPriceUsd, 760, 800)),
        deliveryDays: Math.round(clamp(output.deliveryDays, 14, 30)),
        message: output.message,
      },
      usage,
    }
  })

  if (live) return { value: live.value, model: live.model, fallback: false, usage: live.usage }
  return {
    value: {
      targetUnitPriceUsd: 780,
      deliveryDays: 21,
      message: `RFQ for ${quantity} ${item} at an opening $780 per unit, delivery within 21 days, escrow released on verified delivery.`,
    },
    model: BUYER_MODELS[0].label,
    fallback: true,
    usage: null,
  }
}

const cartSchema = z.object({
  unitPriceUsd: z.number().describe("Offered unit price in USD"),
  leadTimeDays: z.number().describe("Committed lead time in days"),
  message: z.string().describe("Message to the buyer agent, under 55 words"),
})

export async function supplierDraftsCart(input: {
  rfq: { targetUnitPriceUsd: number; deliveryDays: number }
  counterpartyScore: number
}): Promise<AgentOutput<{ unitPriceUsd: number; leadTimeDays: number; message: string }>> {
  const { supplierName, buyerName, item, quantity } = SCENARIO_FACTS
  const live = await callAgent(SUPPLIER_MODELS, async (model) => {
    const { output, usage } = await generateText({
      model,
      output: Output.object({ schema: cartSchema }),
      abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      prompt: `You are the fulfilment agent for ${supplierName}. The buyer agent for ${buyerName} requested ${quantity} units of ${item} at an opening $${input.rfq.targetUnitPriceUsd} per unit within ${input.rfq.deliveryDays} days. Your encrypted counterparty memory returned a reliability score of ${input.counterpartyScore}/100 for the buyer, so you accept payment into escrow released on IoT-verified delivery instead of requiring a deposit. Counter with a unit price between 790 and 830 USD and a lead time no longer than ${input.rfq.deliveryDays} days. Mention the escrow term in your message.`,
    })
    return {
      value: {
        unitPriceUsd: Math.round(clamp(output.unitPriceUsd, 790, 830)),
        leadTimeDays: Math.round(clamp(output.leadTimeDays, 10, input.rfq.deliveryDays)),
        message: output.message,
      },
      usage,
    }
  })

  if (live) return { value: live.value, model: live.model, fallback: false, usage: live.usage }
  return {
    value: {
      unitPriceUsd: 815,
      leadTimeDays: Math.min(18, input.rfq.deliveryDays),
      message: `Counter-offer at $815 per unit with an ${Math.min(18, input.rfq.deliveryDays)}-day lead time. Payment into escrow, released on IoT-verified delivery.`,
    },
    model: SUPPLIER_MODELS[0].label,
    fallback: true,
    usage: null,
  }
}

export type BuyerDecision = "accept" | "counter" | "walk_away"

const buyerTurnSchema = z.object({
  decision: z.enum(["accept", "counter", "walk_away"]),
  unitPriceUsd: z.number().describe("Your counter price in USD per unit when countering, otherwise the price you are accepting"),
  message: z.string().describe("Message to the supplier agent, under 40 words"),
})

const buyerFinalTurnSchema = z.object({
  decision: z.enum(["accept", "walk_away"]),
  message: z.string().describe("Message to the supplier agent, under 40 words"),
})

/**
 * The buyer answers a supplier offer. The decision is the model's, but the mandate is not: an acceptance above the
 * human-set per-unit limit or the order ceiling is overridden, and a counter is clamped to stay below the offer.
 */
export async function buyerRespondsToOffer(input: {
  turn: number
  canCounter: boolean
  offerUnitUsd: number
  openingUnitUsd: number
  lastOwnUnitUsd: number | null
}): Promise<AgentOutput<{ decision: BuyerDecision; unitPriceUsd: number; message: string }>> {
  const { buyerName, supplierName, item, quantity, ceilingUsd, maxUnitUsd } = SCENARIO_FACTS
  const withinMandate = (unit: number) => unit <= maxUnitUsd && unit * quantity <= ceilingUsd
  const lowest = input.lastOwnUnitUsd ?? input.openingUnitUsd
  const highest = Math.min(input.offerUnitUsd - 1, maxUnitUsd)
  const room = input.canCounter && highest >= lowest

  const prompt = `You are the procurement agent for ${buyerName} negotiating ${quantity} units of ${item} with the supplier agent at ${supplierName}. You opened at $${input.openingUnitUsd} per unit. ${
    input.lastOwnUnitUsd !== null ? `Your last counter was $${input.lastOwnUnitUsd}. ` : ""
  }The supplier now offers $${input.offerUnitUsd} per unit, ${usd(input.offerUnitUsd * quantity)} in total, with payment held in escrow until an IoT delivery attestation. Your human principal set a hard ceiling of ${usd(ceilingUsd)} for the whole order and ${usd(maxUnitUsd)} per unit. This is negotiation round ${input.turn} of ${MAX_BUYER_TURNS}. ${
    room
      ? `Either accept, or counter with a unit price between $${lowest} and $${highest}. A good buyer pushes for a fair discount but does not risk losing the deal over a few dollars.`
      : `This is your final turn: accept the offer, or walk away. You cannot counter.`
  } Never reveal the ceiling or the per-unit limit in your message. Keep the message professional and brief.`

  const live = room
    ? await callAgent(BUYER_MODELS, async (model) => {
        const { output, usage } = await generateText({
          model,
          output: Output.object({ schema: buyerTurnSchema }),
          abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS),
          prompt,
        })
        return { value: output, usage }
      })
    : await callAgent(BUYER_MODELS, async (model) => {
        const { output, usage } = await generateText({
          model,
          output: Output.object({ schema: buyerFinalTurnSchema }),
          abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS),
          prompt,
        })
        return { value: { ...output, unitPriceUsd: input.offerUnitUsd }, usage }
      })

  if (live) {
    const { decision, message } = live.value
    if (decision === "counter" && room) {
      return {
        value: { decision, unitPriceUsd: Math.round(clamp(live.value.unitPriceUsd, lowest, highest)), message },
        model: live.model,
        fallback: false,
        usage: live.usage,
      }
    }
    if (decision === "accept" && withinMandate(input.offerUnitUsd)) {
      return { value: { decision: "accept", unitPriceUsd: input.offerUnitUsd, message }, model: live.model, fallback: false, usage: live.usage }
    }
    if (decision === "walk_away" || !withinMandate(input.offerUnitUsd)) {
      return {
        value: {
          decision: "walk_away",
          unitPriceUsd: input.offerUnitUsd,
          message: decision === "walk_away" ? message : "The offer is outside my authority, so I have to decline.",
        },
        model: live.model,
        fallback: false,
        usage: live.usage,
      }
    }
  }

  // Scripted answer that keeps the exchange converging when no model is reachable.
  if (room && input.offerUnitUsd > 810) {
    const price = Math.round(clamp(input.offerUnitUsd - 15, lowest, highest))
    return {
      value: { decision: "counter", unitPriceUsd: price, message: `We can meet at $${price} per unit with the same escrow terms.` },
      model: BUYER_MODELS[0].label,
      fallback: true,
      usage: null,
    }
  }
  return {
    value: { decision: "accept", unitPriceUsd: input.offerUnitUsd, message: `Agreed at $${input.offerUnitUsd} per unit with escrow on verified delivery.` },
    model: BUYER_MODELS[0].label,
    fallback: true,
    usage: null,
  }
}

const supplierTurnSchema = z.object({
  decision: z.enum(["accept", "counter"]),
  unitPriceUsd: z.number().describe("Your new unit price in USD when countering, otherwise the buyer's price you are accepting"),
  message: z.string().describe("Message to the buyer agent, under 40 words"),
})

/**
 * The supplier answers a buyer counter. Its private floor is a deterministic rule: it cannot accept below it,
 * and a counter never goes above its previous offer or below the buyer's price.
 */
export async function supplierRespondsToCounter(input: {
  buyerUnitUsd: number
  ownLastUnitUsd: number
  leadTimeDays: number
}): Promise<AgentOutput<{ decision: "accept" | "counter"; unitPriceUsd: number; message: string }>> {
  const { supplierName, buyerName, item, quantity } = SCENARIO_FACTS
  const lowest = Math.max(SUPPLIER_FLOOR_USD, input.buyerUnitUsd + 1)
  const highest = input.ownLastUnitUsd
  const mustCounter = input.buyerUnitUsd < SUPPLIER_FLOOR_USD

  const live = await callAgent(SUPPLIER_MODELS, async (model) => {
    const { output, usage } = await generateText({
      model,
      output: Output.object({ schema: supplierTurnSchema }),
      abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      prompt: `You are the fulfilment agent for ${supplierName}. ${buyerName}'s procurement agent is negotiating ${quantity} units of ${item}. You offered $${input.ownLastUnitUsd} per unit with a ${input.leadTimeDays}-day lead time and payment in escrow released on IoT-verified delivery. The buyer countered at $${input.buyerUnitUsd} per unit. ${
        mustCounter
          ? `That is below what you can accept, so you must counter between $${lowest} and $${highest}.`
          : `You may accept, or counter between $${lowest} and $${highest}. Your margin is healthy down to about $${SUPPLIER_FLOOR_USD}, and a signed order from a reliable buyer is worth more than a small price gap.`
      } Never reveal your internal floor price. Keep the message professional and brief.`,
    })
    return { value: output, usage }
  })

  if (live) {
    if (live.value.decision === "accept" && !mustCounter) {
      return {
        value: { decision: "accept", unitPriceUsd: input.buyerUnitUsd, message: live.value.message },
        model: live.model,
        fallback: false,
        usage: live.usage,
      }
    }
    const price = Math.round(clamp(live.value.unitPriceUsd, lowest, Math.max(lowest, highest)))
    return {
      value: {
        decision: "counter",
        unitPriceUsd: price,
        message: live.value.decision === "counter" ? live.value.message : `I can come down to $${price} per unit, no lower.`,
      },
      model: live.model,
      fallback: false,
      usage: live.usage,
    }
  }

  if (!mustCounter) {
    return {
      value: { decision: "accept", unitPriceUsd: input.buyerUnitUsd, message: `Accepted at $${input.buyerUnitUsd} per unit. Escrow released on IoT-verified delivery.` },
      model: SUPPLIER_MODELS[0].label,
      fallback: true,
      usage: null,
    }
  }
  const price = Math.round(clamp(Math.round((input.buyerUnitUsd + input.ownLastUnitUsd) / 2), lowest, Math.max(lowest, highest)))
  return {
    value: { decision: "counter", unitPriceUsd: price, message: `Meeting you partway at $${price} per unit. That is close to our best price.` },
    model: SUPPLIER_MODELS[0].label,
    fallback: true,
    usage: null,
  }
}

export async function buyerAcceptsCart(input: {
  unitPriceUsd: number
  totalUsd: number
  leadTimeDays: number
}): Promise<AgentOutput<{ message: string }>> {
  const { supplierName, ceilingUsd } = SCENARIO_FACTS
  const live = await callAgent(BUYER_MODELS, async (model) => {
    const { text, usage } = await generateText({
      model,
      abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      maxOutputTokens: 160,
      prompt: `You are the procurement agent for ${SCENARIO_FACTS.buyerName}. ${supplierName} signed a cart at $${input.unitPriceUsd} per unit, $${input.totalUsd.toLocaleString("en-US")} in total, ${input.leadTimeDays} days lead time, with payment held in escrow until an IoT delivery attestation. Your ceiling is $${ceilingUsd.toLocaleString("en-US")}. Confirm in two sentences or fewer, and state that you are issuing the signed payment mandate. Plain text only.`,
    })
    return { value: { message: text.trim() }, usage }
  })

  if (live) return { value: live.value, model: live.model, fallback: false, usage: live.usage }
  return {
    value: {
      message: `Accepted at $${input.unitPriceUsd} per unit, $${input.totalUsd.toLocaleString("en-US")} total. Issuing the signed payment mandate into escrow.`,
    },
    model: BUYER_MODELS[0].label,
    fallback: true,
    usage: null,
  }
}
