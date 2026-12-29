import { publicPageMetadata } from "@/lib/seo"
import { SupportPageClient } from "./support-page-client"

export const metadata = publicPageMetadata({
  title: "Support",
  description: "Get help from Kairo, Kronova's support assistant, or send an inquiry to the Kronova team.",
  path: "/support",
})

export default function SupportPage() {
  return <SupportPageClient />
}
