import { publicPageMetadata } from "@/lib/seo"
import SignupPageClient from "./pageClient"

export const metadata = publicPageMetadata({
  title: "Create a free account",
  description: "Create a free Kronova account to save agent settlement runs, record ROI and connect your own agents.",
  path: "/signup",
})

export default async function SignupPage() {
  return <SignupPageClient />
}
