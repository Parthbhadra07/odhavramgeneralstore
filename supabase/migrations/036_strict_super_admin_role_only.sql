-- =============================================================================
-- Migration 036: Strictly Restrict User Role Changes to Super Admin Only
-- Re-affirms that ONLY super_admin can change roles (in RLS & RPC)
-- =============================================================================

-- 1. Restrict admin-level update policy on public.users strictly to super_admin
DROP POLICY IF EXISTS "Users super admin update" ON public.users;
CREATE POLICY "Users super admin update" ON public.users
  FOR UPDATE
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- 2. Protect own-profile update policy so non-super-admins cannot self-escalate role
DROP POLICY IF EXISTS "Users update own profile" ON public.users;
CREATE POLICY "Users update own profile" ON public.users
  FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (
    auth.uid() = id
    AND (
      public.is_super_admin()
      OR role = (SELECT u.role FROM public.users u WHERE u.id = auth.uid())
    )
  );

-- 3. Strictly enforce super_admin in admin_set_user_role RPC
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
