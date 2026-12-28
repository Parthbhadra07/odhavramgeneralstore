-- ============================================================================
-- Migration 043: Direct stock reflection on Sales Returns + decimal return qtys
-- Ensures loose/decimal quantities (e.g. 0.5 kg) work in return tables and
-- guarantees stock triggers are properly installed on sales/purchase returns.
-- ============================================================================

DO $$
BEGIN
  ALTER TABLE public.sales_return_items DROP CONSTRAINT IF EXISTS sales_return_items_quantity_check;
  ALTER TABLE public.sales_return_items ALTER COLUMN quantity TYPE NUMERIC(10,3);
  ALTER TABLE public.sales_return_items ADD CONSTRAINT sales_return_items_quantity_check CHECK (quantity > 0);
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.purchase_return_items DROP CONSTRAINT IF EXISTS purchase_return_items_quantity_check;
  ALTER TABLE public.purchase_return_items ALTER COLUMN quantity TYPE NUMERIC(10,3);
  ALTER TABLE public.purchase_return_items ADD CONSTRAINT purchase_return_items_quantity_check CHECK (quantity > 0);
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

CREATE OR REPLACE FUNCTION public.on_sales_return_item_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.apply_stock_movement(
    NEW.product_id,
    NEW.quantity::NUMERIC,
    'sales_return',
    'sales_return',
    NEW.sales_return_id,
    'Sales return — stock restored'
  );

  IF NEW.lot_id IS NOT NULL THEN
    PERFORM public.apply_lot_stock_movement(
      NEW.lot_id,
      NEW.quantity::NUMERIC,
      'sales_return',
      'sales_return',
      NEW.sales_return_id,
      'Sales return lot restore'
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sales_return_stock ON public.sales_return_items;
CREATE TRIGGER trg_sales_return_stock
  AFTER INSERT ON public.sales_return_items
  FOR EACH ROW EXECUTE FUNCTION public.on_sales_return_item_insert();

CREATE OR REPLACE FUNCTION public.on_purchase_return_item_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.apply_stock_movement(
    NEW.product_id,
    -NEW.quantity::NUMERIC,
    'purchase_return',
    'purchase_return',
    NEW.purchase_return_id,
    'Purchase return to supplier'
  );

  IF NEW.lot_id IS NOT NULL THEN
    PERFORM public.apply_lot_stock_movement(
      NEW.lot_id,
      -NEW.quantity::NUMERIC,
      'purchase_return',
      'purchase_return',
      NEW.purchase_return_id,
      'Purchase return lot deduction'
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_purchase_return_stock ON public.purchase_return_items;
CREATE TRIGGER trg_purchase_return_stock
  AFTER INSERT ON public.purchase_return_items
  FOR EACH ROW EXECUTE FUNCTION public.on_purchase_return_item_insert();

NOTIFY pgrst, 'reload schema';
