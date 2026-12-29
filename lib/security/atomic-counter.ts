import type { SupabaseClient } from "@supabase/supabase-js"

const MAX_ATTEMPTS = 5

interface IncrementOptions {
  /** Extra equality filters, e.g. the owning user, so the row is only touched for the right account. */
  match?: Record<string, string>
  /** Other columns written in the same statement as the increment. */
  extra?: Record<string, unknown>
}

/**
 * Increments a numeric column without losing concurrent updates.
 * The write only applies if the column still holds the value that was read, otherwise it
 * re-reads and tries again. Returns the new value, or null if the row is missing or the
 * contention did not clear.
 */
export async function incrementCounter(
  client: SupabaseClient<any, any, any>,
  table: string,
  id: string,
  column: string,
  { match = {}, extra = {} }: IncrementOptions = {},
): Promise<number | null> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let read: any = client.from(table).select(column).eq("id", id)
    for (const [key, value] of Object.entries(match)) read = read.eq(key, value)

    const { data, error } = await read.maybeSingle()
    if (error || !data) return null

    const current = (data as Record<string, unknown>)[column]
    const base = typeof current === "number" ? current : 0

    let write: any = client
      .from(table)
      .update({ ...extra, [column]: base + 1 })
      .eq("id", id)
    for (const [key, value] of Object.entries(match)) write = write.eq(key, value)
    write = current === null || current === undefined ? write.is(column, null) : write.eq(column, current)

    const { data: rows, error: writeError } = await write.select("id")
    if (writeError) return null
    if (rows && rows.length > 0) return base + 1
  }
  return null
}
