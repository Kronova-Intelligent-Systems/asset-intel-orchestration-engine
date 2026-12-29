import { Boxes, FileCode2, FlaskConical, Landmark, ShieldCheck, Stethoscope, Wallet } from "lucide-react"

import { Badge } from "@/components/ui/badge"

const DAML_SDK_VERSION = "3.4.11"
const CANTON_NODE_VERSION = "3.5.16"

const BUILD_SPECS = [
  ["Artifact name", "aethernet-core-3.0.0.dar"],
  ["Daml SDK (build)", `Daml SDK ${DAML_SDK_VERSION}, used to compile the package`],
  [
    "Target runtime",
    `Canton Network node ${CANTON_NODE_VERSION} (Ledger API v2 / HTTP JSON API v2), the participant runtime that executes the contracts`,
  ],
  ["Compiler target", "Daml-LF 2.x, compiled without daml-script runtime bloat"],
  [
    "Package separation",
    "Core ledger templates (contracts/) are strictly decoupled from sandbox bootstrap and test suites (aethernet-scripts), keeping the package footprint on participant nodes minimal.",
  ],
]

const MODULES = [
  {
    id: "settlement",
    icon: Wallet,
    title: "AP2Settlement and AetherNetEscrow",
    subtitle: "Agent Payment Protocol",
    summary: "Governs autonomous machine-to-machine (M2M) intent settlement and conditional escrows.",
    items: [
      [
        "ServiceEscrow",
        "Holds locked settlement liquidity (USDCx, EURx, SIT) tied to a verified intent_ref and cart_ref.",
      ],
      [
        "Atomic burn and mint",
        "After cryptographic verification of an agent's ML-DSA mandate and off-chain delivery proof, the TEE exercises settlement choices that atomically archive the ServiceEscrow and mint an immutable SettlementReceipt.",
      ],
    ],
  },
  {
    id: "tokenization",
    icon: Boxes,
    title: "AssetTokenization",
    subtitle: "Standard Inference Token and currency factory",
    summary: "Manages dynamic asset authorization and the tokenization of verified silicon compute yield.",
    items: [
      [
        "CurrencyRegistry",
        "An administrative factory template (signatory admin) that validates approved currencies and compute assets at runtime through non-consuming choices (MintEscrow), which removes hardcoded asset whitelists.",
      ],
      [
        "TokenizedAsset",
        "Represents standardized compute capacity or tokenized RWAs with explicit valuation, share supply and compliance jurisdiction invariants.",
      ],
      [
        "ProposeTransfer and FractionalShare",
        "Enforces strict Daml multi-party consent through the Propose/Accept pattern, and supports granular liquidity division through the SplitShares choice.",
      ],
      ["DividendPayment", "Automates programmatic yield distribution to fractional share holders."],
    ],
  },
  {
    id: "credit",
    icon: Landmark,
    title: "PCPCreditOrchestrator",
    subtitle: "Canton Programmable Credit Protocol",
    summary: "Enables institutional, custody-native credit markets with sub-transaction privacy.",
    items: [
      [
        "CustodyCollateralVault",
        "Co-signed by a regulated custodian and the borrower (CIP-56 compliant). Uses the UTXO change pattern to carve out and lien-lock exact collateral slices without moving the underlying assets out of regulated custody.",
      ],
      [
        "AgentRFQ",
        "Minted through CurrencyRegistry after the Rust TEE validates the borrower's ML-DSA signature, the hardware PCR attestation hash and the AetherNet KVS risk score. Visible only to the designated lenderCandidates.",
      ],
      [
        "ConfidentialBid",
        "Enforces zero-leakage rate discovery. Competing lenders remain mathematically blind to each other's offered interest rates and LTV terms.",
      ],
      [
        "CreditMandate",
        "Governs the active loan lifecycle: fractional UTXO drawdowns, autonomous margin top-ups (RebalanceMarginCollateral) and deterministic UCC Article 12 default resolution.",
      ],
    ],
  },
  {
    id: "healthfi",
    icon: Stethoscope,
    title: "HealthFiAdjudication",
    subtitle: "Privacy-preserving claims settlement",
    summary: "Automates B2B healthcare claims payouts while keeping Protected Health Information (PHI) off-ledger.",
    items: [
      [
        "ConfidentialClaimOrder",
        "Binds a de-identified EDI 837 claimRef, a cryptographic phiHash proving off-ledger medical necessity, and a SMART on FHIR post-quantum JWT signature.",
      ],
      [
        "ExecuteB2BPayout",
        "A consuming choice exercised by the teeGateway after deterministic rule verification. It atomically generates a HealthcareSettlementReceipt for enterprise ERP reconciliation.",
      ],
    ],
  },
]

const UPLOAD_CODE = `# Upload the package through the Canton HTTP JSON Ledger API v2
curl -X POST \\
  -H "Content-Type: application/octet-stream" \\
  --data-binary @.daml/dist/aethernet-core-3.0.0.dar \\
  http://localhost:7575/v2/packages`

export function DamlContractsDocs() {
  return (
    <div className="space-y-10">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="font-mono text-xs border-primary/40 text-primary bg-primary/5">
            aethernet-core v3.0.0
          </Badge>
          <Badge variant="outline" className="font-mono text-xs border-border/50 text-muted-foreground">
            Daml SDK {DAML_SDK_VERSION}
          </Badge>
          <Badge variant="outline" className="font-mono text-xs border-border/50 text-muted-foreground">
            Canton node {CANTON_NODE_VERSION}
          </Badge>
          <Badge variant="outline" className="font-mono text-xs border-border/50 text-muted-foreground">
            Daml-LF 2.x
          </Badge>
          <Badge variant="outline" className="font-mono text-xs border-border/50 text-muted-foreground">
            Ledger API v2
          </Badge>
        </div>
        <h2 className="text-2xl font-bold">
          <span className="enterprise-text-gradient">Canton Daml smart contract reference</span>
        </h2>
        <p className="text-muted-foreground max-w-3xl leading-relaxed">
          <code className="font-mono text-foreground">aethernet-core-3.0.0</code> is the core ledger settlement package
          for the AetherNet Quantum Universal Agentic Substrate (QUAS). Built with Daml SDK {DAML_SDK_VERSION} and compiled to Daml-LF 2.x, it runs on Canton Network node{" "}
          {CANTON_NODE_VERSION} through Ledger API v2. It defines the on-ledger state machines, multi-party authorization boundaries and UTXO asset
          mechanics executed by the AetherNet Rust Trusted Execution Environment (TEE).
        </p>
      </div>

      <div
        role="note"
        aria-labelledby="sample-vs-live-heading"
        className="flex items-start gap-3 rounded-lg border border-border bg-muted/40 p-4 text-sm"
      >
        <FlaskConical className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" aria-hidden="true" />
        <div className="space-y-2 text-muted-foreground leading-relaxed">
          <p id="sample-vs-live-heading" className="font-medium text-foreground">
            Sample versus live contracts
          </p>
          <p>
            The Daml in the platform repository (
            <code className="font-mono text-foreground">daml/AssetTokenization.daml</code>) is a pure simulation. It
            illustrates the shape of the templates this app calls and is not representative of the contracts live on
            the Canton Network today.
          </p>
          <p>
            The live contracts are published as <code className="font-mono text-foreground">aethernet-core</code> and
            maintained in private repositories. The reference below describes that package, not the sample.
          </p>
        </div>
      </div>

      <div className="flex items-start gap-3 rounded-lg border border-primary/30 bg-primary/5 p-4 text-sm">
        <ShieldCheck className="h-4 w-4 text-primary mt-0.5 shrink-0" aria-hidden="true" />
        <div className="space-y-2 text-muted-foreground leading-relaxed">
          <p>
            <span className="font-medium text-foreground">Open-core architecture boundary.</span> The Daml ledger models
            (<code className="font-mono text-foreground">aethernet-core-3.0.0.dar</code>) and the client SDKs (
            <code className="font-mono text-foreground">kronova-sdk</code>,{" "}
            <code className="font-mono text-foreground">aethernet-pqc-sdk</code>) provide transparent, auditable
            verification interfaces.
          </p>
          <p>
            Off-ledger post-quantum signature verification (FIPS-203/204), hardware remote attestation and semantic risk
            scoring (AetherNet KVS) execute inside hardware-isolated Rust enclaves (
            <code className="font-mono text-foreground">rust-ap2-core</code>) before the gRPC Ledger API v2 command is
            submitted.
          </p>
        </div>
      </div>

      <section aria-labelledby="build-heading" className="space-y-4">
        <h3 id="build-heading" className="text-lg font-semibold text-foreground">
          Package architecture and build specifications
        </h3>
        <div className="enterprise-card p-5">
          <dl className="space-y-3 text-sm">
            {BUILD_SPECS.map(([label, value]) => (
              <div key={label} className="grid sm:grid-cols-[10rem_1fr] gap-1 sm:gap-3">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="text-foreground leading-relaxed break-words">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <p className="text-sm text-muted-foreground max-w-3xl leading-relaxed">
          The Daml contracts for this package are distributed as a DAR and are not part of the open-source platform
          repository.
        </p>
      </section>

      <section aria-labelledby="modules-heading" className="space-y-4">
        <h3 id="modules-heading" className="text-lg font-semibold text-foreground">
          Core contract modules
        </h3>
        <div className="grid lg:grid-cols-2 gap-5">
          {MODULES.map(({ id, icon: Icon, title, subtitle, summary, items }) => (
            <div key={id} className="enterprise-card p-5 space-y-4">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-gradient-to-br from-primary/20 to-accent/10 rounded-lg border border-primary/20">
                  <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
                </div>
                <div>
                  <h4 className="font-semibold text-foreground leading-tight font-mono text-sm">{title}</h4>
                  <p className="text-xs text-muted-foreground">{subtitle}</p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground leading-relaxed">{summary}</p>
              <dl className="space-y-3 text-sm">
                {items.map(([name, description]) => (
                  <div key={name} className="space-y-0.5">
                    <dt className="font-mono text-xs text-primary">{name}</dt>
                    <dd className="text-foreground/90 leading-relaxed">{description}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="deploy-heading" className="space-y-4">
        <div className="space-y-1">
          <h3 id="deploy-heading" className="text-lg font-semibold text-foreground">
            Deploying aethernet-core-3.0.0.dar to Canton node {CANTON_NODE_VERSION}
          </h3>
          <p className="text-sm text-muted-foreground max-w-3xl">
            Upload the package to your participant node through the Canton HTTP JSON Ledger API v2.
          </p>
        </div>
        <div className="enterprise-card overflow-hidden">
          <div className="flex items-center gap-2 px-4 py-2 border-b border-border/40 bg-muted/30">
            <FileCode2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span className="text-xs text-muted-foreground font-mono">upload-dar.sh</span>
          </div>
          <pre className="bg-card/80 text-foreground p-4 text-sm overflow-x-auto font-mono leading-relaxed">
            {UPLOAD_CODE}
          </pre>
        </div>
      </section>
    </div>
  )
}
