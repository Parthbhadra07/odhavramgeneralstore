-- ============================================================================
-- Migration 042: Remember per-customer / credit party product prices
-- Stores custom / last-agreed unit rates per (customer_id, product_id, unit)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.customer_product_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  unit TEXT NOT NULL DEFAULT 'pcs',
  custom_rate NUMERIC(12, 2) NOT NULL CHECK (custom_rate >= 0),
  last_sale_id UUID NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT customer_product_prices_unique UNIQUE (customer_id, product_id, unit)
);

CREATE INDEX IF NOT EXISTS idx_cpp_customer
  ON public.customer_product_prices(customer_id);

ALTER TABLE public.customer_product_prices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "erp_staff_customer_prices" ON public.customer_product_prices;
CREATE POLICY "erp_staff_customer_prices" ON public.customer_product_prices
  FOR ALL USING (public.is_erp_staff()) WITH CHECK (public.is_erp_staff());

NOTIFY pgrst, 'reload schema';
