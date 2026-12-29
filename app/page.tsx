import type { Metadata } from "next"
import { HeroSection } from "@/components/landing/hero-section"
import { ProblemSolutionSection } from "@/components/landing/problem-solution-section"
import { EcosystemShowcase } from "@/components/landing/landing-feature-showcase"
import { HowItWorksSection } from "@/components/landing/how-it-works-section"
import { RoiSustainabilityFocusSection } from "@/components/landing/roi-sustainability-focus-section"
import { DeveloperApiSection } from "@/components/landing/developer-api-section"
import { CtaSection } from "@/components/landing/cta-section"
import { AppInstallBanner } from "@/components/app-install-banner"
import { PWARegister } from "@/components/pwa-register"

export const metadata: Metadata = {
  title: "Post-Quantum Secure Agent Commerce",
  description:
    "Kronova lets AI agents negotiate, sign and settle payments. Mandates are sealed with ML-KEM, signed with ML-DSA, checked by deterministic policy outside the LLM, and settled on Canton. Open source, free to use, and built to connect to AetherNet QUAS and KVS.",
  keywords: [
    "Kronova",
    "post-quantum cryptography",
    "agent commerce",
    "agent-to-agent payments",
    "AI agent payments",
    "ML-KEM",
    "ML-DSA",
    "FIPS 203",
    "FIPS 204",
    "Canton Network",
    "AetherNet QUAS",
    "AetherNet KVS",
    "AI agents",
    "mandate enforcement",
  ],
}

export default function LandingPage() {
  return (
    <div className="flex flex-col min-h-screen bg-background text-foreground">
      <main className="flex-1">
        <HeroSection />
        {/*
        <ProblemSolutionSection />
        <EcosystemShowcase />
        <HowItWorksSection />
        <RoiSustainabilityFocusSection />
        <DeveloperApiSection />
        <CtaSection />
        */}
        
        
      </main>
      <AppInstallBanner />
      <PWARegister />
    </div>
  )
}
