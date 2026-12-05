-- Tiered routing affects automated Ainvox calls only. Manual lead assignment
-- continues to use the existing Round Robin / Least Busy service.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS routing_priority integer NOT NULL DEFAULT 1;

-- Give current profiles a deterministic starting order within each organization.
WITH ranked_profiles AS (
  SELECT p.id,
         row_number() OVER (
           PARTITION BY p.organization_id
           ORDER BY p.routing_priority, p.created_at, p.id
         )::integer AS priority
  FROM public.profiles p
  WHERE p.is_active = true
    AND p.role IN ('sales_agent', 'sales_manager', 'admin', 'field_executive')
)
UPDATE public.profiles p
SET routing_priority = ranked_profiles.priority
FROM ranked_profiles
WHERE ranked_profiles.id = p.id;

CREATE TABLE IF NOT EXISTS public.property_routing_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  priority integer NOT NULL DEFAULT 1 CHECK (priority > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, property_id, agent_id)
);

CREATE INDEX IF NOT EXISTS idx_property_routing_rules_lookup
  ON public.property_routing_rules (organization_id, property_id, priority);

ALTER TABLE public.property_routing_rules ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS property_routing_rules_select_org ON public.property_routing_rules;
CREATE POLICY property_routing_rules_select_org ON public.property_routing_rules
  FOR SELECT TO authenticated
  USING (organization_id = (SELECT p.organization_id FROM public.profiles p WHERE p.id = auth.uid()));

DROP POLICY IF EXISTS property_routing_rules_manage_org ON public.property_routing_rules;
CREATE POLICY property_routing_rules_manage_org ON public.property_routing_rules
  FOR ALL TO authenticated
  USING (
    organization_id = (SELECT p.organization_id FROM public.profiles p WHERE p.id = auth.uid())
    AND public.has_role_permission('can_manage_users')
    AND EXISTS (SELECT 1 FROM public.properties property_row WHERE property_row.id = property_routing_rules.property_id AND property_row.organization_id = property_routing_rules.organization_id)
    AND EXISTS (SELECT 1 FROM public.profiles agent_row WHERE agent_row.id = property_routing_rules.agent_id AND agent_row.organization_id = property_routing_rules.organization_id)
  )
  WITH CHECK (
    organization_id = (SELECT p.organization_id FROM public.profiles p WHERE p.id = auth.uid())
    AND public.has_role_permission('can_manage_users')
    AND EXISTS (SELECT 1 FROM public.properties property_row WHERE property_row.id = property_routing_rules.property_id AND property_row.organization_id = property_routing_rules.organization_id)
    AND EXISTS (SELECT 1 FROM public.profiles agent_row WHERE agent_row.id = property_routing_rules.agent_id AND agent_row.organization_id = property_routing_rules.organization_id)
  );
