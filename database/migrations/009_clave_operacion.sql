-- ============================================================
-- Clave de operación en ventas y abonos: evita registrar dos veces lo
-- mismo cuando se pierde la respuesta y el vendedor vuelve a confirmar.
--
-- La genera el navegador una vez por venta / abono y la repite en cada
-- reintento. El índice único garantiza que solo exista una fila por clave.
-- NULL en todo lo registrado antes (y en devoluciones y anticipos, que
-- van en la misma transacción que su nota).
-- Idempotente: se puede volver a correr.
-- ============================================================

SET @col_existe := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ventas' AND COLUMN_NAME = 'clave_operacion'
);

SET @sql := IF(
  @col_existe = 0,
  'ALTER TABLE ventas
     ADD COLUMN clave_operacion VARCHAR(64) NULL DEFAULT NULL,
     ADD UNIQUE KEY uq_ventas_clave (clave_operacion)',
  'SELECT 1'
);

PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_existe := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'abonos' AND COLUMN_NAME = 'clave_operacion'
);

SET @sql := IF(
  @col_existe = 0,
  'ALTER TABLE abonos
     ADD COLUMN clave_operacion VARCHAR(64) NULL DEFAULT NULL,
     ADD UNIQUE KEY uq_abonos_clave (clave_operacion)',
  'SELECT 1'
);

PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
