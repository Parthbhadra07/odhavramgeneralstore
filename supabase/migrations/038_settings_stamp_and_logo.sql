-- ============================================================================
-- Migration 038: Persist Shop Stamp Designer settings in public.settings
-- Stores Stamp Designer config (shape, color, text, tilt, flags) in DB
-- alongside store_logo_url so reload / other browsers keep exact design.
-- ============================================================================

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS stamp_prefs JSONB;

NOTIFY pgrst, 'reload schema';
