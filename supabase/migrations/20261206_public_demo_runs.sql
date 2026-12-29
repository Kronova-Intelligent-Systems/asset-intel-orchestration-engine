-- Rate-limit ledger for the public (signed-out) AetherNet demo.
-- Only a salted hash of the visitor address is stored. RLS is on with no policies,
-- so only the service role used by the demo route can read or write it.
create table if not exists public.public_demo_runs (
  id uuid primary key default gen_random_uuid(),
  ip_hash text not null,
  created_at timestamptz not null default now()
);

create index if not exists public_demo_runs_ip_created_idx on public.public_demo_runs (ip_hash, created_at desc);
create index if not exists public_demo_runs_created_idx on public.public_demo_runs (created_at desc);

alter table public.public_demo_runs enable row level security;
