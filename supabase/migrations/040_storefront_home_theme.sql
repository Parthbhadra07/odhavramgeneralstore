-- Storefront Home Page theme colors & copy customizable from Admin Settings
ALTER TABLE settings
ADD COLUMN IF NOT EXISTS home_theme JSONB;
