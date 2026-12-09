-- Populate lifecycle_id for new child rows from their lead, so calls,
-- timeline entries, follow-ups, shares, and views stay in the active cycle.
INSERT INTO public.lead_lifecycles (lead_id, organization_id, lifecycle_number, status, started_by)
SELECT l.id, l.organization_id, 1, 'active', l.assigned_to
  FROM public.leads AS l
 WHERE NOT EXISTS (
   SELECT 1 FROM public.lead_lifecycles AS existing
    WHERE existing.lead_id = l.id
 );

UPDATE public.leads AS l
   SET lifecycle_id = latest.id
  FROM (
    SELECT DISTINCT ON (lead_id) id, lead_id
      FROM public.lead_lifecycles
     ORDER BY lead_id, lifecycle_number DESC
  ) AS latest
 WHERE l.id = latest.lead_id
   AND l.lifecycle_id IS NULL;

CREATE OR REPLACE FUNCTION public.set_lead_child_lifecycle_id()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.lifecycle_id IS NULL AND NEW.lead_id IS NOT NULL THEN
    SELECT lifecycle_id
      INTO NEW.lifecycle_id
      FROM public.leads
     WHERE id = NEW.lead_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS calls_set_lead_lifecycle_id ON public.calls;
CREATE TRIGGER calls_set_lead_lifecycle_id
BEFORE INSERT ON public.calls
FOR EACH ROW EXECUTE FUNCTION public.set_lead_child_lifecycle_id();

DROP TRIGGER IF EXISTS lead_activities_set_lead_lifecycle_id ON public.lead_activities;
CREATE TRIGGER lead_activities_set_lead_lifecycle_id
BEFORE INSERT ON public.lead_activities
FOR EACH ROW EXECUTE FUNCTION public.set_lead_child_lifecycle_id();

DROP TRIGGER IF EXISTS followups_set_lead_lifecycle_id ON public.followups;
CREATE TRIGGER followups_set_lead_lifecycle_id
BEFORE INSERT ON public.followups
FOR EACH ROW EXECUTE FUNCTION public.set_lead_child_lifecycle_id();

DROP TRIGGER IF EXISTS property_shares_set_lead_lifecycle_id ON public.property_shares;
CREATE TRIGGER property_shares_set_lead_lifecycle_id
BEFORE INSERT ON public.property_shares
FOR EACH ROW EXECUTE FUNCTION public.set_lead_child_lifecycle_id();

DROP TRIGGER IF EXISTS property_views_set_lead_lifecycle_id ON public.property_views;
CREATE TRIGGER property_views_set_lead_lifecycle_id
BEFORE INSERT ON public.property_views
FOR EACH ROW EXECUTE FUNCTION public.set_lead_child_lifecycle_id();
