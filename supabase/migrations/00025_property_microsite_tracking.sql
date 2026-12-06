-- Public, unguessable property links are tied to a lead/property share row.
ALTER TABLE public.property_shares
  ADD COLUMN IF NOT EXISTS tracking_token UUID;

UPDATE public.property_shares
SET tracking_token = gen_random_uuid()
WHERE tracking_token IS NULL;

ALTER TABLE public.property_shares
  ALTER COLUMN tracking_token SET DEFAULT gen_random_uuid(),
  ALTER COLUMN tracking_token SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_property_shares_tracking_token
  ON public.property_shares(tracking_token);

CREATE TABLE IF NOT EXISTS public.property_views (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ip_address TEXT,
  user_agent TEXT
);

CREATE INDEX IF NOT EXISTS idx_property_views_lead_viewed
  ON public.property_views(organization_id, lead_id, viewed_at DESC);
CREATE INDEX IF NOT EXISTS idx_property_views_property_viewed
  ON public.property_views(organization_id, property_id, viewed_at DESC);

ALTER TABLE public.property_views ENABLE ROW LEVEL SECURITY;

CREATE POLICY "property_views_select_own_org" ON public.property_views
  FOR SELECT USING (
    organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid())
  );

-- Public inserts are performed only by the server using the Supabase service role.
