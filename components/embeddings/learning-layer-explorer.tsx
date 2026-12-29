"use client"

import { useState, useTransition } from "react"
import useSWR from "swr"
import { Loader2, Search, Trash2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useToast } from "@/components/ui/use-toast"
import { searchLearningLayer } from "@/app/actions/learning-layer-actions"
import { deleteLearningEntry, listLearningEntries } from "@/app/actions/learning-layer-settings-actions"
import type { LearningDataResult } from "@/lib/ai/learning-layer-system"

const ENTRIES_KEY = "learning-layer-entries"

async function fetchEntries() {
  const result = await listLearningEntries(10)
  return result.success ? (result.data ?? []) : []
}

function formatDate(value: string) {
  return new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
}

export function LearningLayerExplorer({ onChanged }: { onChanged: () => void }) {
  const { toast } = useToast()
  const { data: entries, isLoading, mutate } = useSWR(ENTRIES_KEY, fetchEntries, { revalidateOnFocus: false })
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<LearningDataResult[] | null>(null)
  const [isSearching, startSearching] = useTransition()
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const runSearch = () => {
    const trimmed = query.trim()
    if (!trimmed) return

    startSearching(async () => {
      const result = await searchLearningLayer(trimmed)
      if (!result.success) {
        toast({ title: "Search failed", description: result.error, variant: "destructive" })
        return
      }
      setResults("data" in result ? ((result.data as LearningDataResult[]) ?? []) : [])
    })
  }

  const remove = async (id: string) => {
    setDeletingId(id)
    const result = await deleteLearningEntry(id)
    setDeletingId(null)

    if (!result.success) {
      toast({ title: "Could not delete", description: result.error, variant: "destructive" })
      return
    }
    await mutate()
    onChanged()
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="text-base">Test retrieval</CardTitle>
          <CardDescription>
            See what an agent would get back from the learning layer with your saved retrieval settings.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            className="flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              runSearch()
            }}
          >
            <div className="flex-1 space-y-2">
              <Label htmlFor="ll-query" className="text-sm">
                Question or topic
              </Label>
              <Input
                id="ll-query"
                placeholder="Which assets showed elevated risk last quarter?"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <Button type="submit" disabled={isSearching || !query.trim()}>
              {isSearching ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="h-4 w-4" aria-hidden="true" />
              )}
              <span className="sr-only">Search</span>
            </Button>
          </form>

          {results !== null && (
            <ul className="space-y-2" aria-live="polite">
              {results.length === 0 ? (
                <li className="text-sm text-muted-foreground">
                  No saved runs met the similarity threshold. Lower it in the settings to widen the match.
                </li>
              ) : (
                results.map((item) => (
                  <li key={item.id} className="rounded-lg border border-border bg-background/40 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-medium text-foreground">{item.name}</p>
                      <Badge variant="outline" className="shrink-0 tabular-nums">
                        {Math.round(item.similarity * 100)}%
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {item.executionType} / {item.executionName}
                    </p>
                  </li>
                ))
              )}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="text-base">Recent entries</CardTitle>
          <CardDescription>The latest runs saved to your learning layer. Remove any you do not want reused.</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-sm text-muted-foreground">Loading entries</p>
          ) : !entries || entries.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nothing saved yet. Run an agent or workflow on your assets with Save to Learning Layer on, or turn on
              automatic saving above.
            </p>
          ) : (
            <ul className="space-y-2">
              {entries.map((entry) => (
                <li
                  key={entry.id}
                  className="flex items-start justify-between gap-3 rounded-lg border border-border bg-background/40 p-3"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="truncate text-sm font-medium text-foreground">{entry.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {entry.execution_type} / {formatDate(entry.created_at)}
                      {entry.success_score !== null && ` / score ${entry.success_score.toFixed(2)}`}
                    </p>
                    {entry.tags && entry.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {entry.tags.slice(0, 4).map((tag) => (
                          <Badge key={tag} variant="secondary" className="text-[10px]">
                            {tag}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => remove(entry.id)}
                    disabled={deletingId === entry.id}
                    className="shrink-0"
                  >
                    {deletingId === entry.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span className="sr-only">Delete {entry.name}</span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
