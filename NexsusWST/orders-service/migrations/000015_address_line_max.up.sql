-- DEF-PLN-040: largo máximo de «Calle y número» (200 caracteres) en lo que se digita o importa.
-- address_line sigue siendo TEXT y no se recorta ningún dato. Las órdenes de canales
-- (source webhook) quedan fuera para no rechazar pedidos externos.
-- Si hubiera una orden manual o de carga masiva más larga, la migración se detiene sin cambiar nada.
-- Antes de aplicarla en un entorno con datos, esta consulta debe devolver 0 filas:
--   SELECT id, company_id, external_ref, source, status, char_length(address_line) AS largo
--   FROM orders WHERE source <> 'webhook' AND char_length(address_line) > 200
--   ORDER BY largo DESC, id;
-- Si devuelve filas, se corrigen con el cliente (no recortarlas) y después se migra.
BEGIN;
ALTER TABLE orders ADD CONSTRAINT orders_address_line_max
    CHECK (source = 'webhook' OR char_length(address_line) <= 200);
COMMIT;
