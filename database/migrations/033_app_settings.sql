-- Server-side settings the app creates for itself, e.g. the Web Push (VAPID) key pair when the
-- host has no VAPID_* variables. Additive only.

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
