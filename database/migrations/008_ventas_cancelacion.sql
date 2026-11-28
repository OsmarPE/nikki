-- ============================================================
-- Cancelar y sustituir notas (por ahora solo apartados / crédito).
--
-- Una nota cancelada NO se borra: queda en el historial con estado
-- 'cancelada', quién, cuándo y por qué. Sus piezas regresan al
-- inventario (movimientos 'devolucion' con el folio) y deja de contar
-- como vendido y como cuenta por cobrar.
--
-- Sus abonos NO se borran al cancelar. Quien cancela decide si se le
-- devuelve dinero a la clienta: la devolución es una fila más en `abonos`
-- con tipo = 'devolucion' y monto NEGATIVO, en la caja de quien la entrega.
-- Así el corte, el efectivo esperado y los ingresos (que suman
-- abonos.monto) la restan solos. Sin devolución, la tienda se queda el
-- anticipo. Al SUSTITUIR, los abonos se mueven a la nota nueva
-- conservando fecha, método y caja.
--
-- sustituida_por / sustituye_a enlazan la nota vieja con la nueva.
-- Idempotente: se puede volver a correr.
-- ============================================================

SET @col_existe := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ventas' AND COLUMN_NAME = 'estado'
);

SET @sql := IF(
  @col_existe = 0,
  'ALTER TABLE ventas
     ADD COLUMN estado ENUM(''activa'',''cancelada'') NOT NULL DEFAULT ''activa'' AFTER tipo_venta,
     ADD COLUMN cancelada_at TIMESTAMP NULL DEFAULT NULL,
     ADD COLUMN cancelada_por INT NULL DEFAULT NULL,
     ADD COLUMN motivo_cancelacion VARCHAR(255) NULL DEFAULT NULL,
     ADD COLUMN sustituida_por INT NULL DEFAULT NULL,
     ADD COLUMN sustituye_a INT NULL DEFAULT NULL,
     ADD KEY idx_ventas_estado (estado),
     ADD CONSTRAINT fk_ventas_cancelada_por FOREIGN KEY (cancelada_por) REFERENCES usuarios (id),
     ADD CONSTRAINT fk_ventas_sustituida_por FOREIGN KEY (sustituida_por) REFERENCES ventas (id),
     ADD CONSTRAINT fk_ventas_sustituye_a FOREIGN KEY (sustituye_a) REFERENCES ventas (id)',
  'SELECT 1'
);

PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- abonos.tipo: 'abono' (pago de la clienta) o 'devolucion' (dinero que se
-- le regresó al cancelar la nota; su monto es negativo).
SET @col_existe := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'abonos' AND COLUMN_NAME = 'tipo'
);

SET @sql := IF(
  @col_existe = 0,
  'ALTER TABLE abonos
     ADD COLUMN tipo ENUM(''abono'',''devolucion'') NOT NULL DEFAULT ''abono'' AFTER venta_id',
  'SELECT 1'
);

PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
