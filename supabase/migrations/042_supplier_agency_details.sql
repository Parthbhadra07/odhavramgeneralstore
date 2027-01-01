-- Extend suppliers table with supplier/agency profile fields
ALTER TABLE public.suppliers
  ADD COLUMN IF NOT EXISTS alt_mobile TEXT,
  ADD COLUMN IF NOT EXISTS fssai_number TEXT,
  ADD COLUMN IF NOT EXISTS state TEXT,
  ADD COLUMN IF NOT EXISTS state_code TEXT,
  ADD COLUMN IF NOT EXISTS salesman_name TEXT,
  ADD COLUMN IF NOT EXISTS salesman_mobile TEXT;
