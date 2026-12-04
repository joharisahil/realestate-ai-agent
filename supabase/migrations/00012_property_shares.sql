CREATE TABLE IF NOT EXISTS public.property_shares (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  sent_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  message_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'sent'
    CHECK (status IN ('sent', 'delivered', 'read', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_property_shares_lead_created
  ON public.property_shares(lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_property_shares_organization
  ON public.property_shares(organization_id);

ALTER TABLE public.property_shares ENABLE ROW LEVEL SECURITY;

CREATE POLICY "property_shares_select_own_org" ON public.property_shares
  FOR SELECT USING (
    organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid())
  );

CREATE POLICY "property_shares_insert_own_org" ON public.property_shares
  FOR INSERT WITH CHECK (
    organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid())
    AND sent_by = auth.uid()
  );
