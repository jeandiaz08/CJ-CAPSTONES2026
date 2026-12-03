BEGIN;
DROP INDEX IF EXISTS idx_inbox_integration_received;
ALTER TABLE integrations
    DROP COLUMN IF EXISTS access_token_enc,
    DROP COLUMN IF EXISTS last_sync_at,
    DROP COLUMN IF EXISTS last_sync_error,
    DROP COLUMN IF EXISTS last_sync_new;
COMMIT;
