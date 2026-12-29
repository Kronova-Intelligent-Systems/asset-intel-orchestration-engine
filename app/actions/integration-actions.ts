"use server"

import crypto from "node:crypto"
import { cookies } from "next/headers"
import { revalidatePath } from "next/cache"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import { SHOPIFY_STATE_COOKIE, isValidShopDomain, triggerShopifyDataSync } from "@/lib/integrations/shopify"

// --- Shopify OAuth Actions ---

export async function initiateShopifyAuth(
  shop: string,
): Promise<{ success: boolean; authUrl?: string; error?: string }> {
  const supabase = await createServerSupabaseClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { success: false, error: "User not authenticated." }
  }

  if (!isValidShopDomain(shop)) {
    return { success: false, error: "Invalid Shopify store URL format." }
  }

  const apiKey = process.env.SHOPIFY_API_KEY
  const scopes = "read_products,read_orders,read_customers"
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/auth/callback/shopify`

  if (!apiKey || !process.env.NEXT_PUBLIC_APP_URL) {
    console.error("Shopify API key or App URL is not configured.")
    return { success: false, error: "Platform configuration error." }
  }

  const state = crypto.randomBytes(16).toString("hex")
  const cookieStore = await cookies()
  cookieStore.set(SHOPIFY_STATE_COOKIE, `${state}:${shop}`, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/api/auth/callback/shopify",
    maxAge: 10 * 60,
  })

  const params = new URLSearchParams({ client_id: apiKey, scope: scopes, redirect_uri: redirectUri, state })
  const authUrl = `https://${shop}/admin/oauth/authorize?${params.toString()}`

  return { success: true, authUrl }
}

export async function resyncShopifyData(integrationId: string): Promise<{ success: boolean; error?: string }> {
  const supabase = await createServerSupabaseClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { success: false, error: "User not authenticated." }
  }

  const { data: integration, error } = await supabase
    .from("external_integrations")
    .select("provider_shop_id")
    .eq("id", integrationId)
    .eq("user_id", user.id)
    .single()

  if (error || !integration || !integration.provider_shop_id) {
    return { success: false, error: "Integration not found or invalid." }
  }

  triggerShopifyDataSync(user.id, integration.provider_shop_id)

  return { success: true }
}

export async function disconnectIntegration(integrationId: string): Promise<{ success: boolean; error?: string }> {
  const supabase = await createServerSupabaseClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { success: false, error: "User not authenticated." }
  }

  const { error } = await supabase.from("external_integrations").delete().eq("id", integrationId).eq("user_id", user.id)

  if (error) {
    return { success: false, error: "Failed to disconnect integration." }
  }

  revalidatePath("/ai-suite/integrations")
  return { success: true }
}
