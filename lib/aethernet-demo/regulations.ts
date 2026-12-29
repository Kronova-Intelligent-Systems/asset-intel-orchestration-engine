import { canonicalJson } from "@/lib/pqc/envelope"
import { sha256Hex } from "./crypto"

export interface RegulationClause {
  id: string
  citation: string
  title: string
  /** Paraphrase of the rule, not statutory text. */
  summary: string
}

/**
 * Paraphrased excerpt of the HIPAA Privacy Rule Safe Harbor method, 45 CFR 164.514(b)(2).
 * Demo corpus only: verify against the current eCFR text before relying on it, and note that this is not legal advice.
 */
export const HIPAA_CORPUS: RegulationClause[] = [
  {
    id: "SH-A",
    citation: "45 CFR 164.514(b)(2)(i)(A)",
    title: "Names",
    summary: "Names of the individual, and of the individual's relatives, employers or household members, must be removed.",
  },
  {
    id: "SH-B",
    citation: "45 CFR 164.514(b)(2)(i)(B)",
    title: "Geographic subdivisions smaller than a State",
    summary:
      "Street address, city, county, precinct, ZIP code and equivalent geocodes must be removed. The first three ZIP digits may stay only when the area they cover holds more than 20,000 people.",
  },
  {
    id: "SH-C",
    citation: "45 CFR 164.514(b)(2)(i)(C)",
    title: "Dates and ages over 89",
    summary:
      "All elements of dates except the year (month, day, admission, discharge, service dates) must be removed. Ages over 89 must be aggregated into a single category of 90 or older.",
  },
  {
    id: "SH-D",
    citation: "45 CFR 164.514(b)(2)(i)(D)",
    title: "Telephone numbers",
    summary: "Telephone numbers must be removed.",
  },
  {
    id: "SH-F",
    citation: "45 CFR 164.514(b)(2)(i)(F)",
    title: "Email addresses",
    summary: "Email addresses must be removed.",
  },
  {
    id: "SH-G",
    citation: "45 CFR 164.514(b)(2)(i)(G)",
    title: "Social security numbers",
    summary: "Social security numbers must be removed.",
  },
  {
    id: "SH-H",
    citation: "45 CFR 164.514(b)(2)(i)(H)",
    title: "Medical record numbers",
    summary: "Medical record numbers must be removed.",
  },
  {
    id: "SH-I",
    citation: "45 CFR 164.514(b)(2)(i)(I)",
    title: "Health plan beneficiary numbers",
    summary: "Health plan beneficiary (member) numbers must be removed.",
  },
  {
    id: "SH-R",
    citation: "45 CFR 164.514(b)(2)(i)(R)",
    title: "Any other unique identifying number, characteristic or code",
    summary: "Any other unique identifying number, characteristic or code, such as a claim number, must be removed.",
  },
  {
    id: "SH-K",
    citation: "45 CFR 164.514(b)(2)(ii)",
    title: "No actual knowledge of re-identification",
    summary:
      "Even with the listed identifiers removed, the data is not de-identified if the covered entity has actual knowledge that what remains could identify the individual alone or in combination with other information.",
  },
]

export const CORPUS_VERSION = "HIPAA Safe Harbor excerpt, demo paraphrase v1"

export const CORPUS_DIGEST = sha256Hex(canonicalJson({ version: CORPUS_VERSION, clauses: HIPAA_CORPUS }))

export const CLAUSE_IDS = new Set(HIPAA_CORPUS.map((clause) => clause.id))

export function corpusPrompt(): string {
  return HIPAA_CORPUS.map((clause) => `${clause.id} (${clause.citation}) ${clause.title}: ${clause.summary}`).join("\n")
}
