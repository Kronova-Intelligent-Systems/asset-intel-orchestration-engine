-- Realized ROI per finished task: one immutable row per agent run, workflow run, work order or ad hoc task.
-- Complements org_roi_baseline_data, which holds the pre-sale projection for a company.
--
-- Rows are append-only: users can read and insert their own rows, never update or delete them.
-- Safe to re-run.

CREATE TABLE IF NOT EXISTS public.roi_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
  subject_type text NOT NULL CHECK (subject_type IN ('agent_run', 'workflow_run', 'work_order', 'task')),
  subject_id text,
  subject_name text,
  task_type text NOT NULL DEFAULT 'general',
  outcome text NOT NULL CHECK (outcome IN ('completed', 'failed')),
  model_id text,
  prompt_tokens integer NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens integer NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
  ai_cost_usd numeric(14, 6) NOT NULL DEFAULT 0 CHECK (ai_cost_usd >= 0),
  tool_cost_usd numeric(14, 6) NOT NULL DEFAULT 0 CHECK (tool_cost_usd >= 0),
  baseline_minutes numeric(10, 2) NOT NULL CHECK (baseline_minutes >= 0),
  review_minutes numeric(10, 2) NOT NULL DEFAULT 0 CHECK (review_minutes >= 0),
  hourly_rate_usd numeric(10, 2) NOT NULL CHECK (hourly_rate_usd >= 0),
  minutes_saved numeric(10, 2) NOT NULL DEFAULT 0,
  labor_value_usd numeric(14, 2) NOT NULL DEFAULT 0,
  error_cost_avoided_usd numeric(14, 2) NOT NULL DEFAULT 0 CHECK (error_cost_avoided_usd >= 0),
  net_value_usd numeric(14, 2) NOT NULL DEFAULT 0,
  roi_pct numeric(12, 2),
  confidence text NOT NULL CHECK (confidence IN ('measured', 'mixed', 'estimated')),
  basis jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS roi_events_user_created_idx ON public.roi_events (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS roi_events_user_subject_idx ON public.roi_events (user_id, subject_type, subject_id);

ALTER TABLE public.roi_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "roi_events_select_own" ON public.roi_events;
CREATE POLICY "roi_events_select_own" ON public.roi_events
  FOR SELECT TO authenticated USING (user_id = auth.uid());

DROP POLICY IF EXISTS "roi_events_insert_own" ON public.roi_events;
CREATE POLICY "roi_events_insert_own" ON public.roi_events
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
