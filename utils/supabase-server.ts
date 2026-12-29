import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { Database } from '@/lib/supabase'

export default function useSupabaseServer(
  cookieStore: Awaited<ReturnType<typeof cookies>>
  ) {
    return createServerClient<Database>(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
                {
                      cookies: {
                              get(name: string) {
                                        return cookieStore.get(name)?.value
                                                },
                                                      },
                                                          }
                                                            )
                                                            }
