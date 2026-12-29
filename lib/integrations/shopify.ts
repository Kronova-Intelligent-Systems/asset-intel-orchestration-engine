import crypto from "node:crypto"
import { cookies } from "next/headers"
import { after } from "next/server"
import { revalidatePath } from "next/cache"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import { EmbeddingSystem } from "@/lib/embeddings/embedding-system"
import { decryptSecret, encryptSecret, fromByteaHex, toByteaHex } from "@/lib/security/secret-box"

const SHOPIFY_API_VERSION = "2024-04"
const REQUEST_TIMEOUT_MS = 15_000

export const SHOPIFY_STATE_COOKIE = "shopify_oauth_state"

const SHOP_DOMAIN_PATTERN = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/

export function isValidShopDomain(shop: unknown): shop is string {
  return typeof shop === "string" && shop.length <= 100 && SHOP_DOMAIN_PATTERN.test(shop)
}

/** Shopify signs every callback; the HMAC covers all query params except `hmac` itself. */
export function verifyShopifyCallbackHmac(searchParams: URLSearchParams): boolean {
  const apiSecret = process.env.SHOPIFY_API_SECRET
  const received = searchParams.get("hmac")
  if (!apiSecret || !received) return false

  const message = [...searchParams.entries()]
    .filter(([key]) => key !== "hmac")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("&")

  const expected = Buffer.from(crypto.createHmac("sha256", apiSecret).update(message).digest("hex"))
  const actual = Buffer.from(received)
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual)
}

export async function completeShopifyOAuth(
  code: string,
  shop: string,
  state: string | null,
): Promise<{ success: boolean; error?: string }> {
  const apiKey = process.env.SHOPIFY_API_KEY
  const apiSecret = process.env.SHOPIFY_API_SECRET

  if (!apiKey || !apiSecret) {
    return { success: false, error: "configuration_error" }
  }

  if (!isValidShopDomain(shop)) {
    return { success: false, error: "invalid_shop" }
  }

  const supabase = await createServerSupabaseClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { success: false, error: "session_expired" }
  }

  const cookieStore = await cookies()
  const stored = cookieStore.get(SHOPIFY_STATE_COOKIE)?.value
  cookieStore.delete(SHOPIFY_STATE_COOKIE)

  const expected = Buffer.from(stored ?? "")
  const actual = Buffer.from(state ? `${state}:${shop}` : "")
  if (!stored || expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    return { success: false, error: "invalid_state" }
  }

  try {
    const response = await fetch(`https://${shop}/admin/oauth/access_token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: apiKey, client_secret: apiSecret, code }),
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })

    if (!response.ok) {
      throw new Error(`Token exchange failed with status ${response.status}`)
    }

    const { access_token, scope } = await response.json()
    if (typeof access_token !== "string" || typeof scope !== "string") {
      throw new Error("Unexpected token exchange response")
    }

    const { error: dbError } = await supabase.from("external_integrations").upsert(
      {
        user_id: user.id,
        provider: "shopify",
        provider_shop_id: shop,
        encrypted_access_token: toByteaHex(encryptSecret(access_token)),
        scopes: scope.split(","),
        status: "active",
        sync_status: "idle",
      },
      { onConflict: "user_id, provider, provider_shop_id" },
    )

    if (dbError) {
      throw new Error(`Database error: ${dbError.message}`)
    }

    triggerShopifyDataSync(user.id, shop)

    return { success: true }
  } catch (error) {
    console.error("Shopify callback error:", error instanceof Error ? error.message : error)
    return { success: false, error: "shopify_connection_failed" }
  }
}

/** Runs after the response is sent. Server-only: callers must already have authenticated `userId`. */
export function triggerShopifyDataSync(userId: string, shop: string) {
  after(async () => {
    try {
      await syncAndEmbedShopifyProducts(userId, shop)
    } catch (error) {
      console.error("Shopify background sync failed:", error instanceof Error ? error.message : error)
    }
  })
}

async function getShopifyAccessToken(userId: string, shop: string): Promise<string | null> {
  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from("external_integrations")
    .select("encrypted_access_token")
    .eq("user_id", userId)
    .eq("provider", "shopify")
    .eq("provider_shop_id", shop)
    .single()

  if (error || !data) {
    console.error("Could not find access token for shop:", shop)
    return null
  }

  try {
    return decryptSecret(fromByteaHex(data.encrypted_access_token))
  } catch {
    console.error("Stored Shopify token could not be decrypted for shop:", shop)
    return null
  }
}

async function syncAndEmbedShopifyProducts(userId: string, shop: string) {
  if (!isValidShopDomain(shop)) return

  const supabase = await createServerSupabaseClient()
  const accessToken = await getShopifyAccessToken(userId, shop)

  if (!accessToken) {
    await supabase
      .from("external_integrations")
      .update({ sync_status: "failed", sync_error_message: "Reconnect your Shopify store to resume syncing." })
      .eq("user_id", userId)
      .eq("provider_shop_id", shop)
    return
  }

  await supabase
    .from("external_integrations")
    .update({ sync_status: "syncing" })
    .eq("user_id", userId)
    .eq("provider_shop_id", shop)

  try {
    const query = `
      query {
        products(first: 50) {
          edges {
            node {
              id
              title
              descriptionHtml
              handle
              onlineStoreUrl
              featuredImage {
                url
              }
              variants(first: 5) {
                edges {
                  node {
                    price
                    sku
                  }
                }
              }
            }
          }
        }
      }
    `
    const response = await fetch(`https://${shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": accessToken,
      },
      body: JSON.stringify({ query }),
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })

    const { data: shopifyData, errors } = await response.json()

    if (errors) {
      throw new Error(`Shopify API error: ${JSON.stringify(errors)}`)
    }

    const products = shopifyData.products.edges.map((edge: any) => edge.node)

    if (products.length === 0) {
      await supabase
        .from("external_integrations")
        .update({
          sync_status: "completed",
          last_sync_at: new Date().toISOString(),
          sync_error_message: "No products found to sync.",
        })
        .eq("user_id", userId)
        .eq("provider_shop_id", shop)
      return
    }

    const documents = products.map((product: any) => ({
      id: product.id,
      content: `Product: ${product.title}. Description: ${product.descriptionHtml ? product.descriptionHtml.replace(/<[^>]*>?/gm, " ") : ""}`,
      metadata: {
        source: "shopify",
        type: "product",
        shop,
        handle: product.handle,
        url: product.onlineStoreUrl,
        imageUrl: product.featuredImage?.url,
        price: product.variants.edges[0]?.node.price,
      },
    }))

    const embeddingSystem = new EmbeddingSystem(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    )

    await embeddingSystem.createEmbeddings(
      documents,
      userId,
      `${shop} Products`,
      `Product catalog embeddings for ${shop}`,
    )

    await supabase
      .from("external_integrations")
      .update({ sync_status: "completed", last_sync_at: new Date().toISOString(), sync_error_message: null })
      .eq("user_id", userId)
      .eq("provider_shop_id", shop)
  } catch (error) {
    console.error("Error during Shopify sync:", error instanceof Error ? error.message : error)
    await supabase
      .from("external_integrations")
      .update({ sync_status: "failed", sync_error_message: "Sync failed. Please try again." })
      .eq("user_id", userId)
      .eq("provider_shop_id", shop)
  } finally {
    revalidatePath("/ai-suite/integrations")
  }
}
