-- Backfill profiles that still have only their legacy text role assigned.
-- Match within each organization so role IDs cannot cross tenant boundaries.
WITH legacy_profiles AS (
  SELECT p.id, p.organization_id,
    CASE lower(trim(p.role))
      WHEN 'admin' THEN 'admin'
      WHEN 'owner' THEN 'admin'
      WHEN 'sales_manager' THEN 'sales_manager'
      WHEN 'sales manager' THEN 'sales_manager'
      WHEN 'sales agent' THEN 'sales_agent'
      WHEN 'sales_agent' THEN 'sales_agent'
      WHEN 'agent' THEN 'sales_agent'
      WHEN 'field executive' THEN 'field_executive'
      WHEN 'field_executive' THEN 'field_executive'
      WHEN 'field representative' THEN 'field_executive'
      WHEN 'social media manager' THEN 'social_media_manager'
      WHEN 'social_media_manager' THEN 'social_media_manager'
      WHEN 'receptionist' THEN 'receptionist'
      ELSE lower(trim(replace(p.role, ' ', '_')))
    END AS expected_role_key
  FROM public.profiles p
  WHERE p.role_id IS NULL
)
UPDATE public.profiles AS p
SET role_id = matched_role.id
FROM legacy_profiles AS legacy
CROSS JOIN LATERAL (
  SELECT r.id
  FROM public.roles r
  WHERE r.organization_id = legacy.organization_id
    AND lower(trim(replace(r.role_key, ' ', '_'))) = legacy.expected_role_key
  ORDER BY r.created_at, r.id
  LIMIT 1
) AS matched_role
WHERE p.id = legacy.id;

-- Keep the legacy text role valid for older modules when a custom role is assigned.
CREATE OR REPLACE FUNCTION public.sync_profile_role_compat()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  selected_role_key text;
BEGIN
  IF NEW.role_id IS NULL AND NEW.organization_id IS NOT NULL THEN
    SELECT id INTO NEW.role_id
    FROM public.roles
    WHERE organization_id = NEW.organization_id
      AND lower(trim(replace(role_key, ' ', '_'))) = lower(trim(replace(COALESCE(NEW.role, 'sales_agent'), ' ', '_')))
    ORDER BY created_at, id
    LIMIT 1;
  END IF;

  IF NEW.role_id IS NOT NULL THEN
    SELECT lower(trim(replace(role_key, ' ', '_'))) INTO selected_role_key
    FROM public.roles
    WHERE id = NEW.role_id AND organization_id = NEW.organization_id;

    NEW.role := CASE selected_role_key
      WHEN 'admin' THEN 'admin'
      WHEN 'sales_manager' THEN 'sales_manager'
      WHEN 'sales_agent' THEN 'sales_agent'
      WHEN 'agent' THEN 'sales_agent'
      WHEN 'field_executive' THEN 'field_executive'
      WHEN 'field_representative' THEN 'field_executive'
      WHEN 'social_media_manager' THEN 'social_media_manager'
      ELSE 'sales_agent'
    END;
  END IF;
  RETURN NEW;
END;
$$;

-- Review any unmatched legacy role values before enforcing NOT NULL:
-- SELECT id, organization_id, role FROM public.profiles WHERE role_id IS NULL;

