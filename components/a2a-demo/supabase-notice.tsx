import { Info } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"

export function SupabaseNotice() {
  return (
    <Alert>
      <Info className="h-4 w-4" aria-hidden="true" />
      <AlertTitle>About your sign-in during this demo</AlertTitle>
      <AlertDescription className="space-y-2">
        <p>
          For demo purposes, your Supabase connection stays intact while the demo runs. You remain signed in, and each run is recorded as
          an A2A task in Supabase.
        </p>
        <p>
          In live production, you are prompted to sign in to our bare-metal, sovereign, post-quantum-secure AetherNet QUAS and KVS
          enclave servers instead.
        </p>
      </AlertDescription>
    </Alert>
  )
}
