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
  SELECT EXISTS (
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
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

CREATE OR REPLACE FUNCTION public.admin_set_user_role(target_id uuid, new_role text)
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor_role text;
  result public.users;
BEGIN
  SELECT role::text INTO actor_role FROM public.users WHERE id = auth.uid();

  IF actor_role IS DISTINCT FROM 'super_admin' THEN
    RAISE EXCEPTION 'Only super admin can change user roles';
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

  IF target_id = auth.uid() AND new_role IS DISTINCT FROM 'super_admin' THEN
    RAISE EXCEPTION 'You cannot remove your own super admin role';
  END IF;

  UPDATE public.users
  SET role = new_role::public.user_role
  WHERE id = target_id
  RETURNING * INTO result;

  IF result IS NULL THEN
    RAISE EXCEPTION 'User not found';
  END IF;

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_user_role(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_user_role(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
