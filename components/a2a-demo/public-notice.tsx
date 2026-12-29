import Link from "next/link"
import { ArrowRight, Info } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { PILOT } from "@/lib/pilot/config"

export function PublicNotice() {
  return (
    <Alert>
      <Info className="h-4 w-4" aria-hidden="true" />
      <AlertTitle>You are running the public demo</AlertTitle>
      <AlertDescription>
        Runs use live models and real post-quantum cryptography on the open-source stand-ins. Nothing is saved, and each visitor gets a few runs an
        hour.{" "}
        <Link href="/login?redirect=/ai-suite/a2a-demo" className="font-medium text-foreground underline underline-offset-4">
          Sign in
        </Link>{" "}
        to keep runs as A2A tasks with ROI.
      </AlertDescription>
    </Alert>
  )
}

export function PublicNextSteps() {
  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-4 sm:p-6 md:flex-row md:items-center md:justify-between">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold tracking-tight text-foreground">Take it further</h2>
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Create a free account to save runs, record ROI and wire your own agents in. To run against the AetherNet QUAS and KVS enclave, talk to us
            about the enterprise pilot.
          </p>
        </div>
        <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
          <Button asChild>
            <Link href="/signup">
              Create a free account
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
          <Button asChild variant="outline">
            <a href={PILOT.url} target="_blank" rel="noopener noreferrer">
              Enterprise pilot
            </a>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
