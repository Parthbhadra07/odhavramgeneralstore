-- ============================================================================
-- Migration 037: Stock & Purchase Manager + Accountant Roles
-- 1. Adds 'stock_purchase_manager' and 'accountant' to public.user_role enum
-- 2. Updates public.is_erp_staff() so RLS permits ERP data access for new roles
-- 3. Updates public.admin_set_user_role() to allow Super Admin assignment of new roles
-- ============================================================================

DO $$
BEGIN
  ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'stock_purchase_manager';
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'accountant';
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.is_erp_staff()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.users
    WHERE id = auth.uid()
      AND role::text IN (
        'super_admin',
        'admin',
        'staff',
        'cashier',
        'stock_purchase_manager',
        'accountant'
      )
      AND COALESCE(is_active, true) = true
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE;

CREATE OR REPLACE FUNCTION public.admin_set_user_role(target_id uuid, new_role text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor_role text;
BEGIN
  SELECT role::text INTO actor_role FROM public.users WHERE id = auth.uid();

  IF actor_role IS NULL OR actor_role <> 'super_admin' THEN
    RAISE EXCEPTION 'Only a Super Admin can change user roles.';
  END IF;

  IF target_id = auth.uid() AND new_role <> 'super_admin' THEN
    RAISE EXCEPTION 'Cannot demote your own Super Admin account.';
  END IF;

  IF new_role NOT IN (
    'customer',
    'admin',
    'super_admin',
    'staff',
    'cashier',
    'stock_purchase_manager',
    'accountant'
  ) THEN
    RAISE EXCEPTION 'Invalid role: %', new_role;
  END IF;

  UPDATE public.users
  SET role = new_role::public.user_role,
      updated_at = NOW()
  WHERE id = target_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found.';
  END IF;

  RETURN json_build_object('ok', true, 'id', target_id, 'role', new_role);
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_set_user_role(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
