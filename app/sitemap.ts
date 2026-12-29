import type { MetadataRoute } from "next"

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://app.kronova.io"
  const lastModified = new Date()

  return [
    { url: baseUrl, lastModified, changeFrequency: "weekly", priority: 1 },
    { url: `${baseUrl}/platform`, lastModified, changeFrequency: "weekly", priority: 0.9 },
    { url: `${baseUrl}/demo`, lastModified, changeFrequency: "weekly", priority: 0.9 },
    { url: `${baseUrl}/docs`, lastModified, changeFrequency: "weekly", priority: 0.7 },
    { url: `${baseUrl}/about`, lastModified, changeFrequency: "monthly", priority: 0.6 },
    { url: `${baseUrl}/support`, lastModified, changeFrequency: "monthly", priority: 0.5 },
    { url: `${baseUrl}/signup`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${baseUrl}/login`, lastModified, changeFrequency: "monthly", priority: 0.5 },
  ]
}
