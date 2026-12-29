import { A2ADemo } from "@/components/a2a-demo/a2a-demo"
import { publicPageMetadata } from "@/lib/seo"

export const metadata = publicPageMetadata({
  title: "Live Agent Settlement Demo",
  description:
    "Watch two AI agents negotiate and settle a purchase over post-quantum sealed messages, or run a regulated work order that a signed QA panel checks. Live models and real ML-KEM and ML-DSA cryptography, free to run with no account.",
  path: "/demo",
})

export default function PublicDemoPage() {
  return (
    <main>
      <A2ADemo variant="public" />
    </main>
  )
}
