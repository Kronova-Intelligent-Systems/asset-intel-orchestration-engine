"use client"

import { useState, useTransition } from "react"
import useSWR from "swr"
import { Bot, CheckCircle2, Coins, Loader2, Workflow } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { getStarterPackStatus, loadStarterPack } from "@/app/actions/starter-pack-actions"
import { STARTER_AGENT_TEMPLATE_IDS, STARTER_WORKFLOWS } from "@/lib/starter-pack/definitions"
import { STARTER_ASSETS } from "@/lib/starter-pack/assets"

interface FeedbackMessage {
  kind: "success" | "error"
  text: string
}

export function StarterPackCard() {
  const { data: status, mutate } = useSWR("starter-pack-status", () => getStarterPackStatus())
  const [isPending, startTransition] = useTransition()
  const [message, setMessage] = useState<FeedbackMessage | null>(null)

  function handleLoad() {
    setMessage(null)
    startTransition(async () => {
      const response = await loadStarterPack()
      if (!response.success) {
        setMessage({ kind: "error", text: response.error })
        return
      }
      const { agentsCreated, workflowsCreated, assetsCreated, missingTemplates } = response.result
      const created = `Added ${agentsCreated} agents, ${workflowsCreated} workflows and ${assetsCreated} sample assets.`
      setMessage(
        missingTemplates.length > 0
          ? { kind: "error", text: `${created} ${missingTemplates.length} templates were not found; try again later.` }
          : { kind: "success", text: created },
      )
      await mutate()
    })
  }

  // Hidden while loading, when signed out, and once the user already has the pack.
  if (!status || (status.provisioned && !message)) return null

  return (
    <Card className="border-primary/30 bg-primary/5">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Starter pack</CardTitle>
        <CardDescription>
          Add a ready-to-use set of agents, workflows and sample assets to your account. They are your own copies, so
          you can edit or delete them. Anything you already have is kept, and only new items are added.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
          <li className="flex items-center gap-2">
            <Bot className="size-4 shrink-0" aria-hidden="true" />
            {STARTER_AGENT_TEMPLATE_IDS.length} agents for monitoring, alerts, maintenance, valuation and compliance
          </li>
          <li className="flex items-center gap-2">
            <Workflow className="size-4 shrink-0" aria-hidden="true" />
            {STARTER_WORKFLOWS.length} workflows: {STARTER_WORKFLOWS.map((workflow) => workflow.name).join(", ")}
          </li>
          <li className="flex items-center gap-2">
            <Coins className="size-4 shrink-0" aria-hidden="true" />
            {STARTER_ASSETS.length} sample assets across crypto, stablecoins, tokenized RWAs, cash, equities, bonds, real
            estate and equipment
          </li>
        </ul>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          {status.provisioned ? null : (
            <Button size="sm" onClick={handleLoad} disabled={isPending}>
              {isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              {isPending ? "Adding" : "Load starter pack"}
            </Button>
          )}
          {message ? (
            <p
              role="status"
              className={
                message.kind === "success"
                  ? "flex items-center gap-1 text-xs text-green-600 dark:text-green-400"
                  : "text-xs text-destructive"
              }
            >
              {message.kind === "success" ? <CheckCircle2 className="size-3" aria-hidden="true" /> : null}
              {message.text}
            </p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
