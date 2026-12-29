import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

const SECTIONS = [
  {
    title: "What is live in this run",
    items: [
      "ML-DSA-65 signatures on the mandate, the delivery and every verdict, plus ML-KEM-1024 sealed routing.",
      "The worker and all four verifiers (Gemini, Grok, OpenAI and Anthropic) are real model calls from different providers.",
      "The deterministic gate and the policy decision are ordinary code that recomputes the outcome from the signed documents.",
    ],
  },
  {
    title: "What is modelled",
    items: [
      "The escrow, release and refund. They are shown as ledger steps but nothing touches a Canton network.",
      "The regulation corpus is a paraphrased ten-clause excerpt of the HIPAA Safe Harbor rule, for demonstration only.",
      "QUAS and KVS run as in-process stand-ins unless an enterprise enclave is connected.",
    ],
  },
  {
    title: "What the confidence number means",
    items: [
      "It is the share of verifiers that agree on the least certain record. It measures consistency across independent checkers.",
      "A dissent only counts if it cites a real clause and quotes text that appears in the delivery. Ungrounded votes lower agreement.",
      "It is not proof that the work is right. Deterministic checks and a human review path sit beside it for that reason.",
    ],
  },
  {
    title: "Where QUAS ensembles fit",
    items: [
      "Numeric work, such as reconciliations, pricing or risk figures, can be verified by recomputing it many ways and comparing the spread.",
      "That would be one more signed verifier in the panel, with its own key and its own vote. This demo does not run QUAS ensembles.",
    ],
  },
]

export function WorkOrderNotes() {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Reading this demo honestly</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-5 md:grid-cols-2">
        {SECTIONS.map((section) => (
          <section key={section.title} className="space-y-2">
            <h3 className="text-sm font-semibold text-foreground">{section.title}</h3>
            <ul className="space-y-1.5 text-sm leading-relaxed text-muted-foreground">
              {section.items.map((item) => (
                <li key={item} className="flex gap-2">
                  <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-muted-foreground" aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </CardContent>
    </Card>
  )
}
