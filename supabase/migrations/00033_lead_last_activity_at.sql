ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS last_activity_at timestamptz;

ALTER TABLE public.leads
  ALTER COLUMN last_activity_at SET DEFAULT now();

-- Existing leads use their most recent activity, falling back to creation time.
UPDATE public.leads AS l
SET last_activity_at = COALESCE(activity.latest_activity_at, l.created_at)
FROM (
  SELECT lead_id, organization_id, MAX(created_at) AS latest_activity_at
  FROM public.lead_activities
  GROUP BY lead_id, organization_id
) AS activity
WHERE activity.lead_id = l.id
  AND activity.organization_id = l.organization_id;

UPDATE public.leads
SET last_activity_at = created_at
WHERE last_activity_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_leads_org_last_activity_at
  ON public.leads (organization_id, last_activity_at DESC);

CREATE OR REPLACE FUNCTION public.refresh_lead_last_activity_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  affected_lead_id uuid;
  affected_organization_id uuid;
BEGIN
  IF TG_OP = 'UPDATE' OR TG_OP = 'DELETE' THEN
    affected_lead_id := OLD.lead_id;
    affected_organization_id := OLD.organization_id;

    UPDATE public.leads AS l
    SET last_activity_at = COALESCE(
      (SELECT MAX(a.created_at)
       FROM public.lead_activities AS a
       WHERE a.lead_id = affected_lead_id
         AND a.organization_id = affected_organization_id),
      l.created_at
    )
    WHERE l.id = affected_lead_id
      AND l.organization_id = affected_organization_id;
  END IF;

  IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
    affected_lead_id := NEW.lead_id;
    affected_organization_id := NEW.organization_id;

    UPDATE public.leads AS l
    SET last_activity_at = COALESCE(
      (SELECT MAX(a.created_at)
       FROM public.lead_activities AS a
       WHERE a.lead_id = affected_lead_id
         AND a.organization_id = affected_organization_id),
      l.created_at
    )
    WHERE l.id = affected_lead_id
      AND l.organization_id = affected_organization_id;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_refresh_lead_last_activity_at ON public.lead_activities;
CREATE TRIGGER trg_refresh_lead_last_activity_at
AFTER INSERT OR UPDATE OR DELETE ON public.lead_activities
FOR EACH ROW
EXECUTE FUNCTION public.refresh_lead_last_activity_at();
