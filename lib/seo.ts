import type { Metadata } from "next"

const SHARE_IMAGE_ALT = "Kronova: post-quantum secure agent commerce"

/**
 * Metadata for a public page. The title is the bare page name because the root layout adds " | Kronova",
 * and Open Graph and Twitter are repeated here because a page that sets its own replaces the layout's whole object,
 * including the generated share image.
 */
export function publicPageMetadata({ title, description, path }: { title: string; description: string; path: string }): Metadata {
  const images = [{ url: "/opengraph-image", width: 1200, height: 630, alt: SHARE_IMAGE_ALT }]
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: "Kronova Intelligent Systems", title, description, url: path, images },
    twitter: { card: "summary_large_image", title, description, images: ["/twitter-image"] },
  }
}

/** Metadata for a page that should not appear in search results: account flows, shared links and tracking pages. */
export function privatePageMetadata(title: string): Metadata {
  return { title, robots: { index: false, follow: false } }
}
