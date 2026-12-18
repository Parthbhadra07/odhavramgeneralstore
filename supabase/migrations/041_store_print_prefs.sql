-- Persist receipt & barcode printer preferences in database across browsers and devices
ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS print_prefs JSONB DEFAULT NULL;
