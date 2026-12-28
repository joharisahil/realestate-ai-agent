-- Agent-level read visibility for leads and records attached to leads.
-- Branch admins, sales managers, and superadmins keep their existing branch scope.

DROP POLICY IF EXISTS leads_branch_select ON public.leads;
CREATE POLICY leads_branch_select ON public.leads FOR SELECT TO authenticated
USING (
  organization_id = public.ef_current_profile_org_id()
  AND (public.ef_is_superadmin() OR branch_id = public.ef_current_profile_branch_id())
  AND (
    public.ef_current_profile_role() NOT IN ('sales_agent', 'field_executive')
    OR assigned_to = auth.uid()
  )
);

DROP POLICY IF EXISTS calls_branch_select ON public.calls;
CREATE POLICY calls_branch_select ON public.calls FOR SELECT TO authenticated
USING (
  organization_id = public.ef_current_profile_org_id()
  AND EXISTS (
    SELECT 1
    FROM public.leads l
    WHERE l.id = calls.lead_id
      AND l.organization_id = calls.organization_id
      AND (public.ef_is_superadmin() OR l.branch_id = public.ef_current_profile_branch_id())
      AND (
        public.ef_current_profile_role() NOT IN ('sales_agent', 'field_executive')
        OR l.assigned_to = auth.uid()
      )
  )
);

DROP POLICY IF EXISTS followups_branch_select ON public.followups;
CREATE POLICY followups_branch_select ON public.followups FOR SELECT TO authenticated
USING (
  organization_id = public.ef_current_profile_org_id()
  AND EXISTS (
    SELECT 1
    FROM public.leads l
    WHERE l.id = followups.lead_id
      AND l.organization_id = followups.organization_id
      AND (public.ef_is_superadmin() OR l.branch_id = public.ef_current_profile_branch_id())
      AND (
        public.ef_current_profile_role() NOT IN ('sales_agent', 'field_executive')
        OR l.assigned_to = auth.uid()
      )
  )
);

DROP POLICY IF EXISTS call_queue_select_org ON public.call_queue;
CREATE POLICY call_queue_select_org ON public.call_queue FOR SELECT TO authenticated
USING (
  organization_id = public.ef_current_profile_org_id()
  AND EXISTS (
    SELECT 1
    FROM public.leads l
    WHERE l.id = call_queue.lead_id
      AND l.organization_id = call_queue.organization_id
      AND (public.ef_is_superadmin() OR l.branch_id = public.ef_current_profile_branch_id())
      AND (
        public.ef_current_profile_role() NOT IN ('sales_agent', 'field_executive')
        OR l.assigned_to = auth.uid()
      )
  )
);

-- The prior FOR ALL management policy also granted SELECT and would OR-bypass
-- the scoped queue SELECT policy above. Preserve its existing write access while
-- limiting reads to call_queue_select_org.
DROP POLICY IF EXISTS call_queue_manage_org ON public.call_queue;
CREATE POLICY call_queue_insert_manage_org ON public.call_queue FOR INSERT TO authenticated
WITH CHECK (
  organization_id = (SELECT p.organization_id FROM public.profiles p WHERE p.id = auth.uid())
  AND public.has_role_permission('can_manage_users')
);
CREATE POLICY call_queue_update_manage_org ON public.call_queue FOR UPDATE TO authenticated
USING (
  organization_id = (SELECT p.organization_id FROM public.profiles p WHERE p.id = auth.uid())
  AND public.has_role_permission('can_manage_users')
)
WITH CHECK (
  organization_id = (SELECT p.organization_id FROM public.profiles p WHERE p.id = auth.uid())
  AND public.has_role_permission('can_manage_users')
);
CREATE POLICY call_queue_delete_manage_org ON public.call_queue FOR DELETE TO authenticated
USING (
  organization_id = (SELECT p.organization_id FROM public.profiles p WHERE p.id = auth.uid())
  AND public.has_role_permission('can_manage_users')
);

NOTIFY pgrst, 'reload schema';
