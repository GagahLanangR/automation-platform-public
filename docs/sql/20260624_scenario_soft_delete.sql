-- Migration: Add deleted_at column to test_scenarios for soft-delete support
-- Scenarios with lifecycle_status = 'archived' AND deleted_at IS NOT NULL are considered soft-deleted.
-- They are hidden from the normal scenario list and can be restored or hard-deleted from the admin management page.

ALTER TABLE public.test_scenarios
  ADD COLUMN IF NOT EXISTS deleted_at timestamp with time zone DEFAULT NULL;

COMMENT ON COLUMN public.test_scenarios.deleted_at IS 'Timestamp when scenario was soft-deleted. NULL = active. Set together with lifecycle_status = ''archived''.';

CREATE INDEX IF NOT EXISTS idx_test_scenarios_deleted_at
  ON public.test_scenarios (deleted_at)
  WHERE deleted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_test_scenarios_lifecycle_deleted
  ON public.test_scenarios (lifecycle_status, deleted_at);
