-- ============================================================================
-- Migration 039: Allow fractional small quantities (e.g. 0.100, 0.250, 0.500 kg)
-- for loose items across online cart_items, order_items, and stock_movements
-- ============================================================================

-- 1. Allow decimal quantities in online cart_items
DO $$
BEGIN
  ALTER TABLE public.cart_items DROP CONSTRAINT IF EXISTS cart_items_quantity_check;
  ALTER TABLE public.cart_items ALTER COLUMN quantity TYPE NUMERIC(10,3);
  ALTER TABLE public.cart_items ADD CONSTRAINT cart_items_quantity_check CHECK (quantity > 0);
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- 2. Allow decimal quantities in online order_items
DO $$
BEGIN
  ALTER TABLE public.order_items DROP CONSTRAINT IF EXISTS order_items_quantity_check;
  ALTER TABLE public.order_items ALTER COLUMN quantity TYPE NUMERIC(10,3);
  ALTER TABLE public.order_items ADD CONSTRAINT order_items_quantity_check CHECK (quantity > 0);
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- 3. Allow decimal quantities in stock_movements ledger
DO $$
BEGIN
  ALTER TABLE public.stock_movements ALTER COLUMN quantity TYPE NUMERIC(10,3);
  ALTER TABLE public.stock_movements ALTER COLUMN stock_before TYPE NUMERIC(10,3);
  ALTER TABLE public.stock_movements ALTER COLUMN stock_after TYPE NUMERIC(10,3);
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- 4. Upgrade apply_stock_movement RPC to accept NUMERIC(10,3)
DROP FUNCTION IF EXISTS public.apply_stock_movement(UUID, INTEGER, stock_movement_type, TEXT, UUID, TEXT);
DROP FUNCTION IF EXISTS public.apply_stock_movement(UUID, NUMERIC, stock_movement_type, TEXT, UUID, TEXT);

CREATE OR REPLACE FUNCTION public.apply_stock_movement(
  p_product_id UUID,
  p_quantity NUMERIC,
  p_movement_type stock_movement_type,
  p_reference_type TEXT DEFAULT NULL,
  p_reference_id UUID DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before NUMERIC(10,3);
  v_after NUMERIC(10,3);
BEGIN
  SELECT COALESCE(stock, 0)::NUMERIC(10,3)
  INTO v_before
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  v_after := ROUND((v_before + p_quantity)::NUMERIC, 3);
  IF v_after < 0 THEN
    RAISE EXCEPTION 'Insufficient stock. Available: %', v_before;
  END IF;

  UPDATE public.products SET stock = v_after WHERE id = p_product_id;

  INSERT INTO public.stock_movements (
    product_id, movement_type, quantity, stock_before, stock_after,
    reference_type, reference_id, notes, created_by
  ) VALUES (
    p_product_id, p_movement_type, ROUND(p_quantity::NUMERIC, 3), v_before, v_after,
    p_reference_type, p_reference_id, p_notes, auth.uid()
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.apply_stock_movement(UUID, NUMERIC, stock_movement_type, TEXT, UUID, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
