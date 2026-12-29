import type { Metadata } from "next"
import { PlatformAudiences } from "@/components/platform/platform-audiences"
import { PlatformCapabilities } from "@/components/platform/platform-capabilities"
import { PlatformHero } from "@/components/platform/platform-hero"
import { PlatformClosingCta, PlatformPathway } from "@/components/platform/platform-pathway"

export const metadata: Metadata = {
  title: "The AI Business Suite: what you can do",
  description:
    "A free reference platform for building and governing AI agents. Run agents and workflows, search your own data, connect assets and watch agents negotiate and settle a deal with post-quantum sealed, signed mandates, then see the path to AetherNet QUAS and KVS.",
  alternates: { canonical: "/platform" },
  openGraph: {
    type: "website",
    siteName: "Kronova Intelligent Systems",
    title: "The AI Business Suite: what you can do",
    description:
      "A free reference platform for building and governing AI agents, including a live demo of agents negotiating and settling a deal with post-quantum sealed mandates.",
    url: "/platform",
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: "Kronova: post-quantum secure agent commerce",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "The AI Business Suite: what you can do",
    description:
      "A free reference platform for building and governing AI agents, including a live demo of agents negotiating and settling a deal with post-quantum sealed mandates.",
    images: [
      {
        url: "/twitter-image",
        width: 1200,
        height: 630,
        alt: "Kronova: post-quantum secure agent commerce",
      },
    ],
    creator: "@KronovaAI",
    site: "@KronovaAI",
  },
}

export default function PlatformPage() {
  return (
    <main>
      <PlatformHero />
      <PlatformCapabilities />
      <PlatformAudiences />
      <PlatformPathway />
      <PlatformClosingCta />
    </main>
  )
}
