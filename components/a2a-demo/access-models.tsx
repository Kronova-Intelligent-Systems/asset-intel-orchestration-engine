import { Container, FlaskConical, KeyRound, Network, ShieldCheck, type LucideIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

interface AccessModel {
  icon: LucideIcon
  title: string
  body: string
}

const MODELS: AccessModel[] = [
  {
    icon: ShieldCheck,
    title: "Dedicated enclaves and sovereign environments",
    body: "Deploy QUAS and KVS inside hardware-isolated Trusted Execution Environments or Confidential VMs in your own cloud or on bare-metal and edge infrastructure. Your data stays encrypted and isolated, so neither host operators nor Kronova can access your plaintext data.",
  },
  {
    icon: Container,
    title: "Kubernetes clusters",
    body: "Orchestrate containerized services across Kubernetes clusters for scalable enterprise production and multi-service workflows. Where hardware isolation is required, use enclave-backed worker pools.",
  },
  {
    icon: Network,
    title: "Flexible topology, edge to ledger",
    body: "Bring your own cloud or your own silicon (x86, ARM and RISC-V), or run offline-first edge meshes that settle deterministically on Canton. QUAS and KVS are not tied to one cloud, CPU architecture, AI model or ledger.",
  },
]

const ENCLAVE_ACCESS = [
  {
    step: "1",
    title: "Attest the hardware",
    body: "Before any key is released, the enclave proves what hardware and code it is running through a remote attestation quote.",
  },
  {
    step: "2",
    title: "The HSM releases keys",
    body: "The PQC HSM verifies the quote, then provisions the customer's ML-KEM wrapped master key to that enclave only.",
  },
  {
    step: "3",
    title: "Only you can decrypt",
    body: "Data opens only inside your attested enclave. Other customers, host operators and Kronova cannot read your plaintext.",
  },
]

const PATH = [
  {
    step: "1",
    title: "You are here: the sandbox demo",
    body: "The run above uses the same ML-DSA and ML-KEM code paths as the enterprise stack, with QUAS and KVS stand-ins in this app's server process.",
  },
  {
    step: "2",
    title: "Build on the open-source SDKs",
    body: "Use aethernet-pqc-sdk and kronova-sdk to sign mandates and seal messages in your own agents. Nothing about your agent code changes when the backend does.",
  },
  {
    step: "3",
    title: "Pick your topology",
    body: "Through the enterprise pilot, choose a dedicated enclave, a Kubernetes cluster or a hybrid edge deployment, and move your agents onto it.",
  },
]

export function AccessModels() {
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-base">Architecture and access models</CardTitle>
          <Badge variant="outline" className="font-normal">
            Enterprise deployment options
          </Badge>
        </div>
        <CardDescription>
          AetherNet QUAS and KVS are designed to be architecture- and cloud-agnostic, giving teams flexible deployment options without
          giving up zero-trust security.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ul className="grid gap-3 lg:grid-cols-3">
          {MODELS.map(({ icon: Icon, title, body }) => (
            <li key={title} className="flex flex-col gap-2 rounded-lg border border-border p-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">{title}</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
            </li>
          ))}
        </ul>

        <div className="rounded-lg border border-border p-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-primary" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-foreground">Your enclave is only reachable by you</h3>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            In production, each customer gets their own isolated enclave, and only that customer can reach it. Access is enforced by the
            AetherNet omni-agnostic post-quantum hardware security module (PQC HSM) together with remote attestation.
          </p>
          <ol className="mt-3 grid gap-3 md:grid-cols-3">
            {ENCLAVE_ACCESS.map(({ step, title, body }) => (
              <li key={step} className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border text-xs font-semibold text-foreground"
                >
                  {step}
                </span>
                <div className="space-y-1">
                  <h4 className="text-sm font-medium text-foreground">{title}</h4>
                  <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-xs text-muted-foreground">
            In this demo the HSM and attestation are not running. The platform only signs each run with an ML-DSA attestation, and the
            sandbox is shared, so no per-customer isolation applies here.
          </p>
        </div>

        <div className="rounded-lg border border-border bg-muted/30 p-4">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-foreground">From this demo to your own environment</h3>
          </div>
          <ol className="mt-3 grid gap-4 md:grid-cols-3">
            {PATH.map(({ step, title, body }) => (
              <li key={step} className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground"
                >
                  {step}
                </span>
                <div className="space-y-1">
                  <h4 className="text-sm font-medium text-foreground">{title}</h4>
                  <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <p className="text-xs text-muted-foreground">
          In a customer-operated enclave, vector embeddings in KVS are sealed with AES-256-GCM and ML-KEM key encapsulation, and are
          decrypted only inside hardware-protected memory after remote attestation. This demo does not run in an enclave and does not
          perform attestation. Deployment options are described by Kronova and are provisioned through the enterprise pilot.
        </p>
      </CardContent>
    </Card>
  )
}
