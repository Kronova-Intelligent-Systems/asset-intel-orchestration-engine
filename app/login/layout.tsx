import type React from "react"
import { publicPageMetadata } from "@/lib/seo"

export const metadata = publicPageMetadata({
  title: "Sign in",
  description: "Sign in to Kronova to run saved agent settlements, record ROI and manage your agents and assets.",
  path: "/login",
})

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children
}
