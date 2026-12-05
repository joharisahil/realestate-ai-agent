ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS settings jsonb DEFAULT '{
    "business_hours": {"start": "09:00", "end": "18:00", "timezone": "Asia/Kolkata"},
    "breaks": [{"start": "13:00", "end": "14:00", "label": "Lunch"}],
    "after_hours_action": "text_and_queue"
  }'::jsonb;

ALTER TABLE public.organizations ALTER COLUMN settings SET DEFAULT '{
  "business_hours": {"start": "09:00", "end": "18:00", "timezone": "Asia/Kolkata"},
  "breaks": [{"start": "13:00", "end": "14:00", "label": "Lunch"}],
  "after_hours_action": "text_and_queue"
}'::jsonb;

UPDATE public.organizations
SET settings = jsonb_set(
  jsonb_set(
    jsonb_set(
      COALESCE(settings, '{}'::jsonb),
      '{business_hours}',
      '{"start":"09:00","end":"18:00","timezone":"Asia/Kolkata"}'::jsonb || COALESCE(settings->'business_hours', '{}'::jsonb),
      true
    ),
    '{breaks}', COALESCE(settings->'breaks', '[{"start":"13:00","end":"14:00","label":"Lunch"}]'::jsonb), true
  ),
  '{after_hours_action}', COALESCE(settings->'after_hours_action', '"text_and_queue"'::jsonb), true
);

CREATE TABLE IF NOT EXISTS public.call_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  priority integer NOT NULL DEFAULT 0 CHECK (priority IN (0, 1)),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  scheduled_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  retry_chain_id uuid,
  excluded_agent_ids uuid[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.call_queue ADD COLUMN IF NOT EXISTS retry_chain_id uuid;
ALTER TABLE public.call_queue ADD COLUMN IF NOT EXISTS excluded_agent_ids uuid[] NOT NULL DEFAULT '{}';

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
