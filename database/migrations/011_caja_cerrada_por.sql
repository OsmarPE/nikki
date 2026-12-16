-- ============================================================
-- sesiones_caja.cerrada_por: quién hizo el corte. Un administrador puede
-- cerrar la caja que otra persona dejó abierta, y queda registrado.
-- NULL en las cajas abiertas y en los cortes anteriores a esta migración
-- (esos siempre los hizo quien abrió la caja).
-- Idempotente: se puede volver a correr.
-- ============================================================

SET @col_existe := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sesiones_caja' AND COLUMN_NAME = 'cerrada_por'
);

SET @sql := IF(
  @col_existe = 0,
  'ALTER TABLE sesiones_caja
     ADD COLUMN cerrada_por INT NULL DEFAULT NULL,
     ADD CONSTRAINT fk_sesiones_cerrada_por FOREIGN KEY (cerrada_por) REFERENCES usuarios (id)',
  'SELECT 1'
);

PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
