-- Fixed-window rate limiter shared by API routes.
-- consume_rate_limit increments a bucket's counter for the current window in a single
-- upsert, so concurrent requests cannot both read the same count and slip past the limit.
-- RLS is on with no policies and the function is executable only by the service role.
create table if not exists public.api_rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (bucket, window_start)
);

create index if not exists api_rate_limits_window_idx on public.api_rate_limits (window_start);

alter table public.api_rate_limits enable row level security;

create or replace function public.consume_rate_limit(
  p_bucket text,
  p_window_seconds integer,
  p_cost integer default 1
) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_window timestamptz;
  v_hits integer;
begin
  if p_window_seconds < 1 or p_cost < 1 then
    raise exception 'invalid rate limit arguments';
  end if;

  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  insert into public.api_rate_limits as r (bucket, window_start, hits)
  values (p_bucket, v_window, p_cost)
  on conflict (bucket, window_start) do update set hits = r.hits + p_cost
  returning r.hits into v_hits;

  -- Housekeeping on roughly one call in a hundred; expired windows no longer count toward any limit.
  if random() < 0.01 then
    delete from public.api_rate_limits where window_start < now() - interval '1 day';
  end if;

  return v_hits;
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;
