import type React from "react"
import { privatePageMetadata } from "@/lib/seo"

export const metadata = privatePageMetadata("Shared business card")

export default function SharedCardLayout({ children }: { children: React.ReactNode }) {
  return children
}
