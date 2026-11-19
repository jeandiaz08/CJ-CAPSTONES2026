-- Integraciones por consulta (API Mock de Ismael, reunión del 12-11-2026).
-- Shopify y Mercado Libre no avisan por webhook en el mock: Nexus consulta cada
-- cierto tiempo las órdenes pagadas del cliente con su token. Las órdenes
-- consultadas entran por la MISMA bandeja (webhook_inbox) que los webhooks, así
-- que no se duplican y se procesan con el mismo flujo.
--   · access_token_enc: token del canal del cliente (AES-GCM con INTEGRATIONS_KEY;
--     nunca se devuelve por la API).
--   · last_sync_*: resultado de la última consulta (pantalla Integraciones).
-- Índice para «último evento», «errores 24 h» y «últimos eventos» por conexión (M9).
BEGIN;

ALTER TABLE integrations
    ADD COLUMN IF NOT EXISTS access_token_enc TEXT,
    ADD COLUMN IF NOT EXISTS last_sync_at     TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_sync_error  TEXT,
    ADD COLUMN IF NOT EXISTS last_sync_new    INT;

CREATE INDEX IF NOT EXISTS idx_inbox_integration_received
    ON webhook_inbox (integration_id, received_at DESC);

COMMIT;
