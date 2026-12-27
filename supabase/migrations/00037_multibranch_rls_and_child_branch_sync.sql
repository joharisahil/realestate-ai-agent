-- Branch-aware RLS for the primary CRM entities. Superadmins remain tenant-scoped
-- but can see every branch in their organization. Sales agents retain own-lead scope.

CREATE OR REPLACE FUNCTION public.ef_current_profile_org_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT organization_id FROM public.profiles WHERE id = auth.uid() $$;

CREATE OR REPLACE FUNCTION public.ef_current_profile_branch_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT branch_id FROM public.profiles WHERE id = auth.uid() $$;

CREATE OR REPLACE FUNCTION public.ef_current_profile_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT regexp_replace(lower(coalesce(
    CASE WHEN lower(coalesce(p.role, '')) = 'superadmin' THEN p.role ELSE r.role_key END,
    p.role,
    ''
  )), '[ -]+', '_', 'g')
  FROM public.profiles p
  LEFT JOIN public.roles r ON r.id = p.role_id
  WHERE p.id = auth.uid()
$$;

CREATE OR REPLACE FUNCTION public.ef_is_superadmin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT public.ef_current_profile_role() = 'superadmin' $$;

REVOKE ALL ON FUNCTION public.ef_current_profile_org_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ef_current_profile_branch_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ef_current_profile_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ef_is_superadmin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ef_current_profile_org_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_current_profile_branch_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_current_profile_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_is_superadmin() TO authenticated;

CREATE INDEX IF NOT EXISTS idx_leads_org_branch ON public.leads (organization_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_properties_org_branch ON public.properties (organization_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_calls_org_branch ON public.calls (organization_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_followups_org_branch ON public.followups (organization_id, branch_id);

-- Keep the child branch value in sync for new inserts. Reads below use the lead's
-- current branch so transfers preserve access to the full historical timeline.
CREATE OR REPLACE FUNCTION public.ef_set_child_branch_from_lead()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NEW.branch_id IS NULL THEN
    SELECT l.branch_id INTO NEW.branch_id
    FROM public.leads l
    WHERE l.id = NEW.lead_id AND l.organization_id = NEW.organization_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_calls_branch_from_lead ON public.calls;
CREATE TRIGGER trg_calls_branch_from_lead
  BEFORE INSERT ON public.calls FOR EACH ROW EXECUTE FUNCTION public.ef_set_child_branch_from_lead();
DROP TRIGGER IF EXISTS trg_followups_branch_from_lead ON public.followups;
CREATE TRIGGER trg_followups_branch_from_lead
  BEFORE INSERT ON public.followups FOR EACH ROW EXECUTE FUNCTION public.ef_set_child_branch_from_lead();

UPDATE public.calls c SET branch_id = l.branch_id
FROM public.leads l
WHERE c.lead_id = l.id AND c.organization_id = l.organization_id AND c.branch_id IS DISTINCT FROM l.branch_id;
UPDATE public.followups f SET branch_id = l.branch_id
FROM public.leads l
WHERE f.lead_id = l.id AND f.organization_id = l.organization_id AND f.branch_id IS DISTINCT FROM l.branch_id;

-- Remove the initial organization-only policies, including the policies that
-- could otherwise OR together with these branch restrictions.
DROP POLICY IF EXISTS leads_select_own_org ON public.leads;
DROP POLICY IF EXISTS leads_insert_own_org ON public.leads;
DROP POLICY IF EXISTS leads_update_own_org ON public.leads;
DROP POLICY IF EXISTS leads_delete_admin ON public.leads;
DROP POLICY IF EXISTS select_properties_policy ON public.properties;
DROP POLICY IF EXISTS insert_properties_policy ON public.properties;
DROP POLICY IF EXISTS update_properties_policy ON public.properties;
DROP POLICY IF EXISTS delete_properties_policy ON public.properties;
DROP POLICY IF EXISTS calls_select_own_org ON public.calls;
DROP POLICY IF EXISTS calls_insert_own_org ON public.calls;
DROP POLICY IF EXISTS calls_update_own_org ON public.calls;
DROP POLICY IF EXISTS calls_delete_own_org ON public.calls;
DROP POLICY IF EXISTS followups_select_own_org ON public.followups;
DROP POLICY IF EXISTS followups_insert_own_org ON public.followups;
DROP POLICY IF EXISTS followups_update_own_org ON public.followups;
DROP POLICY IF EXISTS followups_delete_own_org ON public.followups;

CREATE POLICY leads_branch_select ON public.leads FOR SELECT TO authenticated
USING (
  organization_id = public.ef_current_profile_org_id()
  AND (public.ef_is_superadmin() OR branch_id = public.ef_current_profile_branch_id())
  AND (public.ef_current_profile_role() <> 'sales_agent' OR assigned_to = auth.uid())
);
CREATE POLICY leads_branch_insert ON public.leads FOR INSERT TO authenticated
WITH CHECK (
  organization_id = public.ef_current_profile_org_id()
  AND (public.ef_is_superadmin() OR branch_id = public.ef_current_profile_branch_id())
);
CREATE POLICY leads_branch_update ON public.leads FOR UPDATE TO authenticated
USING (
  organization_id = public.ef_current_profile_org_id()
  AND (public.ef_is_superadmin() OR branch_id = public.ef_current_profile_branch_id())
)
WITH CHECK (
  organization_id = public.ef_current_profile_org_id()
  AND (public.ef_is_superadmin() OR branch_id = public.ef_current_profile_branch_id())
);
CREATE POLICY leads_branch_delete ON public.leads FOR DELETE TO authenticated
USING (
  organization_id = public.ef_current_profile_org_id()
  AND (public.ef_is_superadmin() OR branch_id = public.ef_current_profile_branch_id())
  AND public.ef_current_profile_role() IN ('admin', 'sales_manager', 'superadmin')
);

CREATE POLICY properties_branch_select ON public.properties FOR SELECT TO authenticated
USING (organization_id = public.ef_current_profile_org_id() AND (public.ef_is_superadmin() OR branch_id = public.ef_current_profile_branch_id()));
CREATE POLICY properties_branch_insert ON public.properties FOR INSERT TO authenticated
WITH CHECK (organization_id = public.ef_current_profile_org_id() AND (public.ef_is_superadmin() OR branch_id = public.ef_current_profile_branch_id()));
CREATE POLICY properties_branch_update ON public.properties FOR UPDATE TO authenticated
USING (organization_id = public.ef_current_profile_org_id() AND (public.ef_is_superadmin() OR branch_id = public.ef_current_profile_branch_id()))
WITH CHECK (organization_id = public.ef_current_profile_org_id() AND (public.ef_is_superadmin() OR branch_id = public.ef_current_profile_branch_id()));
CREATE POLICY properties_branch_delete ON public.properties FOR DELETE TO authenticated
USING (organization_id = public.ef_current_profile_org_id() AND (public.ef_is_superadmin() OR branch_id = public.ef_current_profile_branch_id()));

CREATE POLICY calls_branch_select ON public.calls FOR SELECT TO authenticated
USING (
  organization_id = public.ef_current_profile_org_id()
  AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = calls.lead_id AND l.organization_id = calls.organization_id
    AND (public.ef_is_superadmin() OR l.branch_id = public.ef_current_profile_branch_id()))
);
CREATE POLICY calls_branch_insert ON public.calls FOR INSERT TO authenticated
WITH CHECK (
  organization_id = public.ef_current_profile_org_id()
  AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = calls.lead_id AND l.organization_id = calls.organization_id
    AND (public.ef_is_superadmin() OR l.branch_id = public.ef_current_profile_branch_id()))
);
CREATE POLICY calls_branch_update ON public.calls FOR UPDATE TO authenticated
USING (organization_id = public.ef_current_profile_org_id() AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = calls.lead_id AND l.organization_id = calls.organization_id AND (public.ef_is_superadmin() OR l.branch_id = public.ef_current_profile_branch_id())))
WITH CHECK (organization_id = public.ef_current_profile_org_id() AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = calls.lead_id AND l.organization_id = calls.organization_id AND (public.ef_is_superadmin() OR l.branch_id = public.ef_current_profile_branch_id())));
CREATE POLICY calls_branch_delete ON public.calls FOR DELETE TO authenticated
USING (organization_id = public.ef_current_profile_org_id() AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = calls.lead_id AND l.organization_id = calls.organization_id AND (public.ef_is_superadmin() OR l.branch_id = public.ef_current_profile_branch_id())));

CREATE POLICY followups_branch_select ON public.followups FOR SELECT TO authenticated
USING (
  organization_id = public.ef_current_profile_org_id()
  AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = followups.lead_id AND l.organization_id = followups.organization_id
    AND (public.ef_is_superadmin() OR l.branch_id = public.ef_current_profile_branch_id()))
);
CREATE POLICY followups_branch_insert ON public.followups FOR INSERT TO authenticated
WITH CHECK (
  organization_id = public.ef_current_profile_org_id()
  AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = followups.lead_id AND l.organization_id = followups.organization_id
    AND (public.ef_is_superadmin() OR l.branch_id = public.ef_current_profile_branch_id()))
);
CREATE POLICY followups_branch_update ON public.followups FOR UPDATE TO authenticated
USING (organization_id = public.ef_current_profile_org_id() AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = followups.lead_id AND l.organization_id = followups.organization_id AND (public.ef_is_superadmin() OR l.branch_id = public.ef_current_profile_branch_id())))
WITH CHECK (organization_id = public.ef_current_profile_org_id() AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = followups.lead_id AND l.organization_id = followups.organization_id AND (public.ef_is_superadmin() OR l.branch_id = public.ef_current_profile_branch_id())));
CREATE POLICY followups_branch_delete ON public.followups FOR DELETE TO authenticated
USING (organization_id = public.ef_current_profile_org_id() AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = followups.lead_id AND l.organization_id = followups.organization_id AND (public.ef_is_superadmin() OR l.branch_id = public.ef_current_profile_branch_id())));
