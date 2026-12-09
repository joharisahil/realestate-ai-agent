-- Backfill any leads that still lack a lifecycle, including organization_id
-- required by the current lead_lifecycles schema.
INSERT INTO public.lead_lifecycles (lead_id, organization_id, lifecycle_number, status, started_by)
SELECT l.id, l.organization_id, 1, 'active', l.assigned_to
  FROM public.leads AS l
 WHERE NOT EXISTS (
   SELECT 1
     FROM public.lead_lifecycles AS existing
    WHERE existing.lead_id = l.id
      AND existing.organization_id = l.organization_id
 );

UPDATE public.leads AS l
   SET lifecycle_id = latest.id
  FROM (
    SELECT DISTINCT ON (organization_id, lead_id) id, organization_id, lead_id
      FROM public.lead_lifecycles
     ORDER BY organization_id, lead_id, lifecycle_number DESC
  ) AS latest
 WHERE l.id = latest.lead_id
   AND l.organization_id = latest.organization_id
   AND l.lifecycle_id IS NULL;
