import { redirect } from "next/navigation"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import { createAdminSupabaseClient } from "@/lib/supabase/admin"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"

export const metadata = {
  title: "Authorize application",
  robots: { index: false, follow: false },
}

function Message({ title, body }: { title: string; body: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="text-center">
        <h1 className="mb-2 text-2xl font-bold text-destructive">{title}</h1>
        <p className="text-muted-foreground">{body}</p>
      </div>
    </main>
  )
}

export default async function AuthorizeConsentPage({
  searchParams,
}: {
  searchParams: Promise<{ request?: string }>
}) {
  const { request: requestId } = await searchParams

  if (!requestId || !/^[0-9a-fA-F-]{36}$/.test(requestId)) {
    return <Message title="Invalid request" body="Missing or malformed authorization request." />
  }

  const supabase = await createServerSupabaseClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect(`/login?oauth_request=${encodeURIComponent(requestId)}`)
  }

  const admin = createAdminSupabaseClient()
  const { data: pending } = await admin.from("oauth_auth_requests").select("*").eq("id", requestId).maybeSingle()

  if (!pending || new Date(pending.expires_at) < new Date() || (pending.user_id && pending.user_id !== user.id)) {
    return <Message title="Request expired" body="This authorization request is no longer valid. Start again from the app." />
  }

  const { data: client } = await admin
    .from("oauth_clients")
    .select("name, description")
    .eq("client_id", pending.client_id)
    .eq("is_active", true)
    .maybeSingle()

  if (!client) {
    return <Message title="Unknown application" body="This application is not registered or has been disabled." />
  }

  const scopes: string[] = String(pending.scope ?? "")
    .split(/\s+/)
    .filter(Boolean)

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-balance">Authorize {client.name}</CardTitle>
          <CardDescription className="text-pretty">
            {client.name} is requesting access to your Kronova account ({user.email}).
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {client.description ? <p className="text-sm text-muted-foreground text-pretty">{client.description}</p> : null}
          <div>
            <p className="mb-2 text-sm font-medium">Requested permissions</p>
            {scopes.length > 0 ? (
              <ul className="flex flex-col gap-1 font-mono text-sm">
                {scopes.map((scope) => (
                  <li key={scope}>{scope}</li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No specific permissions requested.</p>
            )}
          </div>
          <p className="text-xs text-muted-foreground text-pretty">
            You will be sent back to {new URL(pending.redirect_uri).host} after you decide.
          </p>
        </CardContent>
        <CardFooter>
          <form method="POST" action="/api/v1/oauth/authorize/decision" className="flex w-full gap-2">
            <input type="hidden" name="request_id" value={requestId} />
            <Button type="submit" name="decision" value="deny" variant="outline" className="flex-1">
              Deny
            </Button>
            <Button type="submit" name="decision" value="approve" className="flex-1">
              Approve
            </Button>
          </form>
        </CardFooter>
      </Card>
    </main>
  )
}
