-- Granular organization-scoped roles. profiles.role remains temporarily for older modules;
-- role_id is canonical and a trigger keeps the legacy field synchronized during rollout.
CREATE TABLE IF NOT EXISTS public.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  role_key text NOT NULL,
  permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, role_key), UNIQUE (organization_id, name)
);
CREATE INDEX IF NOT EXISTS idx_roles_organization_id ON public.roles(organization_id);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS role_id uuid REFERENCES public.roles(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS idx_profiles_role_id ON public.profiles(role_id);

INSERT INTO public.roles (organization_id, name, role_key, permissions)
SELECT o.id, seed.name, seed.role_key, seed.permissions
FROM public.organizations o
CROSS JOIN (VALUES
  ('Admin', 'admin', '{"can_view_leads":true,"can_edit_leads":true,"can_view_reception":true,"can_view_reports":true,"can_manage_users":true}'::jsonb),
  ('Sales Manager', 'sales_manager', '{"can_view_leads":true,"can_edit_leads":true,"can_view_reception":true,"can_view_reports":true,"can_manage_users":true}'::jsonb),
  ('Agent', 'sales_agent', '{"can_view_leads":true,"can_edit_leads":true,"can_view_reception":false,"can_view_reports":false,"can_manage_users":false}'::jsonb),
  ('Field Executive', 'field_executive', '{"can_view_leads":true,"can_edit_leads":true,"can_view_reception":false,"can_view_reports":false,"can_manage_users":false}'::jsonb),
  ('Social Media Manager', 'social_media_manager', '{"can_view_leads":true,"can_edit_leads":false,"can_view_reception":false,"can_view_reports":true,"can_manage_users":false}'::jsonb),
  ('Receptionist', 'receptionist', '{"can_view_leads":false,"can_edit_leads":false,"can_view_reception":true,"can_view_reports":false,"can_manage_users":false}'::jsonb)
) AS seed(name, role_key, permissions)
ON CONFLICT (organization_id, role_key) DO NOTHING;
UPDATE public.profiles p SET role_id = r.id FROM public.roles r
WHERE r.organization_id = p.organization_id AND r.role_key = CASE p.role
  WHEN 'admin' THEN 'admin' WHEN 'sales_manager' THEN 'sales_manager'
  WHEN 'field_executive' THEN 'field_executive' WHEN 'social_media_manager' THEN 'social_media_manager'
  WHEN 'receptionist' THEN 'receptionist' ELSE 'sales_agent' END;
ALTER TABLE public.profiles ALTER COLUMN role_id SET NOT NULL;

CREATE OR REPLACE FUNCTION public.sync_profile_role_compat()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.role_id IS NULL AND NEW.organization_id IS NOT NULL THEN
    SELECT id INTO NEW.role_id FROM public.roles WHERE organization_id = NEW.organization_id
      AND role_key = COALESCE(NEW.role, 'sales_agent') LIMIT 1;
  END IF;
  IF NEW.role_id IS NOT NULL THEN
    SELECT role_key INTO NEW.role FROM public.roles WHERE id = NEW.role_id AND organization_id = NEW.organization_id;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_profiles_sync_role_compat ON public.profiles;
CREATE TRIGGER trg_profiles_sync_role_compat BEFORE INSERT OR UPDATE OF role_id, role, organization_id
  ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.sync_profile_role_compat();

ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.has_role_permission(permission_key text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p JOIN public.roles r
    ON r.id = p.role_id AND r.organization_id = p.organization_id
    WHERE p.id = auth.uid() AND COALESCE((r.permissions ->> permission_key)::boolean, false));
$$;
DROP POLICY IF EXISTS roles_select_org ON public.roles;
CREATE POLICY roles_select_org ON public.roles FOR SELECT TO authenticated
  USING (organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid()));
DROP POLICY IF EXISTS roles_insert_managers ON public.roles;
CREATE POLICY roles_insert_managers ON public.roles FOR INSERT TO authenticated
  WITH CHECK (organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid()) AND public.has_role_permission('can_manage_users'));
DROP POLICY IF EXISTS roles_update_managers ON public.roles;
CREATE POLICY roles_update_managers ON public.roles FOR UPDATE TO authenticated
  USING (organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid()) AND public.has_role_permission('can_manage_users'))
  WITH CHECK (organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid()) AND public.has_role_permission('can_manage_users'));
DROP POLICY IF EXISTS roles_delete_managers ON public.roles;
CREATE POLICY roles_delete_managers ON public.roles FOR DELETE TO authenticated
  USING (organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid()) AND public.has_role_permission('can_manage_users'));

CREATE OR REPLACE FUNCTION public.seed_default_roles_for_organization()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.roles (organization_id, name, role_key, permissions) VALUES
    (NEW.id, 'Admin', 'admin', '{"can_view_leads":true,"can_edit_leads":true,"can_view_reception":true,"can_view_reports":true,"can_manage_users":true}'::jsonb),
    (NEW.id, 'Agent', 'sales_agent', '{"can_view_leads":true,"can_edit_leads":true,"can_view_reception":false,"can_view_reports":false,"can_manage_users":false}'::jsonb),
    (NEW.id, 'Receptionist', 'receptionist', '{"can_view_leads":false,"can_edit_leads":false,"can_view_reception":true,"can_view_reports":false,"can_manage_users":false}'::jsonb)
  ON CONFLICT (organization_id, role_key) DO NOTHING;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_organizations_seed_roles ON public.organizations;
CREATE TRIGGER trg_organizations_seed_roles AFTER INSERT ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.seed_default_roles_for_organization();
