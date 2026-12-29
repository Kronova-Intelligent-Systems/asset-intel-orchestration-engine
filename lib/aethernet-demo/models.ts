import { anthropic } from "@ai-sdk/anthropic"
import { createGoogleGenerativeAI } from "@ai-sdk/google"
import { openai } from "@ai-sdk/openai"
import { xai } from "@ai-sdk/xai"
import type { EmbeddingModel, LanguageModel } from "ai"

const google = createGoogleGenerativeAI({ apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? process.env.GOOGLE_API_KEY })

export interface ModelCandidate {
  label: string
  model: LanguageModel
  /** Model family used to count how many independent families reviewed. Defaults to the label prefix. */
  family?: string
}

export interface EmbeddingCandidate {
  label: string
  model: EmbeddingModel
}

/**
 * Each agent tries the Vercel AI Gateway first. When the gateway rejects the request (for example
 * the team has no credit balance), it retries once with the project's own provider key, so the
 * agents stay live instead of dropping straight to scripted text.
 */
export const BUYER_MODELS: ModelCandidate[] = [
  { label: "anthropic/claude-haiku-5.5", model: "anthropic/claude-haiku-5.5" },
  { label: "anthropic/claude-haiku-5.5 (direct key)", model: anthropic("claude-haiku-5-5") as unknown as LanguageModel },
]

export const SUPPLIER_MODELS: ModelCandidate[] = [
  { label: "google/gemini-3.5-flash", model: "google/gemini-3.5-flash" },
  { label: "anthropic/claude-sonnet-5.5 (direct key)", model: anthropic("claude-sonnet-5-5") as unknown as LanguageModel },
]

/**
 * Four QA verifiers from four model families: Google Gemini, xAI Grok, OpenAI and Anthropic. Each slot tries the gateway,
 * then that family's own direct key. A slot whose family cannot be reached last falls back to another family's direct
 * key, so the panel stays live, and the run reports how many families actually reviewed rather than assuming four.
 */
export const VERIFIER_MODELS: ModelCandidate[][] = [
  [
    { label: "google/gemini-3.6-flash", model: "google/gemini-3.6-flash", family: "google" },
    { label: "google/gemini-3.5-flash (direct key)", model: google("gemini-3.5-flash") as unknown as LanguageModel, family: "google" },
    { label: "openai/gpt-4.1 (direct key)", model: openai("gpt-4.1") as unknown as LanguageModel, family: "openai" },
  ],
  [
    { label: "xai/grok-4.20", model: "spacexai/grok-4.20-non-reasoning", family: "xai" },
    { label: "xai/grok-4-fast (direct key)", model: xai("grok-4-fast") as unknown as LanguageModel, family: "xai" },
    { label: "anthropic/claude-haiku-5.5 (direct key)", model: anthropic("claude-haiku-5-5") as unknown as LanguageModel, family: "anthropic" },
  ],
  [
    { label: "openai/gpt-4.1", model: "openai/gpt-4.1", family: "openai" },
    { label: "openai/gpt-4.1 (direct key)", model: openai("gpt-4.1") as unknown as LanguageModel, family: "openai" },
  ],
  [
    { label: "anthropic/claude-sonnet-5.5", model: "anthropic/claude-sonnet-5.5", family: "anthropic" },
    { label: "anthropic/claude-sonnet-5.5 (direct key)", model: anthropic("claude-sonnet-5-5") as unknown as LanguageModel, family: "anthropic" },
  ],
]

export const EMBEDDING_MODELS: EmbeddingCandidate[] = [
  { label: "openai/text-embedding-3-small", model: "openai/text-embedding-3-small" },
  {
    label: "openai/text-embedding-3-small (direct key)",
    model: openai.embedding("text-embedding-3-small") as unknown as EmbeddingModel,
  },
]

export async function runWithCandidates<M, T>(
  candidates: { label: string; model: M; family?: string }[],
  run: (model: M) => Promise<T>,
): Promise<{ value: T; label: string; family: string } | null> {
  for (const candidate of candidates) {
    try {
      return { value: await run(candidate.model), label: candidate.label, family: candidate.family ?? candidate.label.split("/")[0] }
    } catch {
      continue
    }
  }
  return null
}
