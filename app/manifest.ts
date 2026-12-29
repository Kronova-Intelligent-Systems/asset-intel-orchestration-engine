import type { MetadataRoute } from "next"

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Kronova: Post-Quantum Secure Agent Commerce",
    short_name: "Kronova",
    description:
      "AI agents negotiate, sign and settle payments. Mandates are sealed with ML-KEM, signed with ML-DSA, checked by deterministic policy outside the LLM, and settled on Canton.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#0047AB",
    icons: [
      { src: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/logos/kronova-logo-icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    shortcuts: [
      {
        name: "Live A2A settlement demo",
        short_name: "A2A demo",
        url: "/ai-suite/a2a-demo",
        icons: [{ src: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "AI Business Suite",
        short_name: "AI Suite",
        url: "/ai-suite",
        icons: [{ src: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
  }
}
