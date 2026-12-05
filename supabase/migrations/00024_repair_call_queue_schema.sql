-- Create the complete queue table for new databases.
CREATE TABLE IF NOT EXISTS public.call_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  priority integer NOT NULL DEFAULT 0 CHECK (priority IN (0, 1)),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  scheduled_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  retry_chain_id uuid,
  excluded_agent_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Repair older/partial versions of call_queue. Defaults backfill existing rows
-- for the non-reference columns; organization_id and lead_id are nullable only
-- when a pre-existing row cannot be safely associated with an organization/lead.
ALTER TABLE public.call_queue
  ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS lead_id uuid REFERENCES public.leads(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS priority integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS scheduled_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS retry_chain_id uuid,
  ADD COLUMN IF NOT EXISTS excluded_agent_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

UPDATE public.call_queue
SET id = COALESCE(id, gen_random_uuid()),
    priority = COALESCE(priority, 0),
    status = CASE WHEN status IN ('pending', 'processing', 'completed', 'failed') THEN status ELSE 'pending' END,
    scheduled_at = COALESCE(scheduled_at, now()),
    attempts = COALESCE(attempts, 0),
    excluded_agent_ids = COALESCE(excluded_agent_ids, '{}'::uuid[]),
    created_at = COALESCE(created_at, now());

ALTER TABLE public.call_queue
  ALTER COLUMN id SET DEFAULT gen_random_uuid(),
  ALTER COLUMN id SET NOT NULL,
  ALTER COLUMN priority SET DEFAULT 0,
  ALTER COLUMN priority SET NOT NULL,
  ALTER COLUMN status SET DEFAULT 'pending',
  ALTER COLUMN status SET NOT NULL,
  ALTER COLUMN scheduled_at SET DEFAULT now(),
  ALTER COLUMN scheduled_at SET NOT NULL,
  ALTER COLUMN attempts SET DEFAULT 0,
  ALTER COLUMN attempts SET NOT NULL,
  ALTER COLUMN excluded_agent_ids SET DEFAULT '{}'::uuid[],
  ALTER COLUMN excluded_agent_ids SET NOT NULL,
  ALTER COLUMN created_at SET DEFAULT now(),
  ALTER COLUMN created_at SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.call_queue'::regclass AND conname = 'call_queue_organization_id_fkey'
  ) THEN
    ALTER TABLE public.call_queue ADD CONSTRAINT call_queue_organization_id_fkey
      FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.call_queue'::regclass AND conname = 'call_queue_lead_id_fkey'
  ) THEN
    ALTER TABLE public.call_queue ADD CONSTRAINT call_queue_lead_id_fkey
      FOREIGN KEY (lead_id) REFERENCES public.leads(id) ON DELETE CASCADE NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.call_queue'::regclass AND contype = 'p'
  ) THEN
    ALTER TABLE public.call_queue ADD CONSTRAINT call_queue_pkey PRIMARY KEY (id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.call_queue'::regclass AND conname = 'call_queue_priority_check'
  ) THEN
    ALTER TABLE public.call_queue ADD CONSTRAINT call_queue_priority_check CHECK (priority IN (0, 1));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.call_queue'::regclass AND conname = 'call_queue_status_check'
  ) THEN
    ALTER TABLE public.call_queue ADD CONSTRAINT call_queue_status_check
      CHECK (status IN ('pending', 'processing', 'completed', 'failed'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.call_queue'::regclass AND conname = 'call_queue_attempts_check'
  ) THEN
    ALTER TABLE public.call_queue ADD CONSTRAINT call_queue_attempts_check CHECK (attempts >= 0);
  END IF;
END;
$$;

-- Require references once any legacy rows have been associated correctly.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.call_queue WHERE organization_id IS NULL) THEN
    ALTER TABLE public.call_queue ALTER COLUMN organization_id SET NOT NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.call_queue WHERE lead_id IS NULL) THEN
    ALTER TABLE public.call_queue ALTER COLUMN lead_id SET NOT NULL;
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_call_queue_dispatch
  ON public.call_queue (organization_id, status, priority DESC, scheduled_at ASC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_call_queue_one_open_item_per_lead
  ON public.call_queue (lead_id)
  WHERE status IN ('pending', 'processing');

ALTER TABLE public.call_queue ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS call_queue_select_org ON public.call_queue;
CREATE POLICY call_queue_select_org ON public.call_queue
  FOR SELECT TO authenticated
  USING (organization_id = (SELECT p.organization_id FROM public.profiles p WHERE p.id = auth.uid()));

DROP POLICY IF EXISTS call_queue_manage_org ON public.call_queue;
CREATE POLICY call_queue_manage_org ON public.call_queue
  FOR ALL TO authenticated
  USING (
    organization_id = (SELECT p.organization_id FROM public.profiles p WHERE p.id = auth.uid())
    AND public.has_role_permission('can_manage_users')
  )
  WITH CHECK (
    organization_id = (SELECT p.organization_id FROM public.profiles p WHERE p.id = auth.uid())
    AND public.has_role_permission('can_manage_users')
  );

-- Refresh PostgREST's schema cache after the migration is applied.
NOTIFY pgrst, 'reload schema';
