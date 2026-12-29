import type React from "react"
import { privatePageMetadata } from "@/lib/seo"

export const metadata = privatePageMetadata("Forgot password")

export default function ForgotPasswordLayout({ children }: { children: React.ReactNode }) {
  return children
}
