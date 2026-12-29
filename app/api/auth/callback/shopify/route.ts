import { completeShopifyOAuth, isValidShopDomain, verifyShopifyCallbackHmac } from "@/lib/integrations/shopify"
import { type NextRequest, NextResponse } from "next/server"

function redirectWithError(request: NextRequest, code: string) {
  return NextResponse.redirect(new URL(`/ai-suite/integrations?error=${encodeURIComponent(code)}`, request.url))
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const code = searchParams.get("code")
  const shop = searchParams.get("shop")
  const state = searchParams.get("state")

  if (!code || !isValidShopDomain(shop)) {
    return redirectWithError(request, "invalid_callback")
  }

  if (!verifyShopifyCallbackHmac(searchParams)) {
    return redirectWithError(request, "invalid_signature")
  }

  const result = await completeShopifyOAuth(code, shop, state)

  if (result.success) {
    return NextResponse.redirect(new URL("/ai-suite/integrations?success=shopify_connected", request.url))
  }

  return redirectWithError(request, result.error ?? "shopify_connection_failed")
}
