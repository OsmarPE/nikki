import type { RowDataPacket } from 'mysql2/promise';
import pool from '@/lib/db';
import type { Abono, Venta } from '@/types';

/**
 * Venta con sus productos y abonos. NO revisa permisos: quien llama decide si se puede ver (token
 * firmado en /nota, `puedeVerVenta` en el panel). Por eso vive aquí y no en actions/: todo lo que
 * exporta un archivo 'use server' se puede llamar desde fuera.
 */
export async function getVentaDetalle(ventaId: number): Promise<Venta | null> {
  const [ventaRows] = await pool.query<RowDataPacket[]>(`
    SELECT v.*, c.nombre AS cliente_nombre, c.telefono AS cliente_telefono, u.nombre AS usuario_nombre,
           COALESCE((SELECT SUM(a.monto) FROM abonos a WHERE a.venta_id = v.id), 0) AS abonado,
           uc.nombre AS cancelada_por_nombre,
           vn.folio  AS sustituida_por_folio,
           vv.folio  AS sustituye_a_folio
    FROM ventas v
    LEFT JOIN clientes c  ON c.id  = v.cliente_id
    LEFT JOIN usuarios u  ON u.id  = v.usuario_id
    LEFT JOIN usuarios uc ON uc.id = v.cancelada_por
    LEFT JOIN ventas  vn  ON vn.id = v.sustituida_por
    LEFT JOIN ventas  vv  ON vv.id = v.sustituye_a
    WHERE v.id = ?
  `, [ventaId]);

  if (!ventaRows[0]) return null;
  const row = ventaRows[0];
  const venta = row as Venta;
  venta.saldo_pendiente = parseFloat((Number(row.total) - Number(row.abonado)).toFixed(2));

  const [detallesRows] = await pool.query<RowDataPacket[]>(`
    SELECT dv.*,
           COALESCE(p.nombre, '[Producto eliminado]') AS producto_nombre,
           COALESCE(p.sku, '—')                       AS producto_sku,
           p.imagen_url                               AS producto_imagen_url
    FROM detalles_ventas dv
    LEFT JOIN productos p ON p.id = dv.producto_id
    WHERE dv.venta_id = ?
  `, [ventaId]);
  venta.detalles = detallesRows as Venta['detalles'];

  if (venta.tipo_venta === 'credito') {
    const [abonosRows] = await pool.query<RowDataPacket[]>(`
      SELECT a.*, u.nombre AS usuario_nombre
      FROM abonos a
      LEFT JOIN usuarios u ON u.id = a.usuario_id
      WHERE a.venta_id = ?
      ORDER BY a.creado_at ASC
    `, [ventaId]);
    venta.abonos = abonosRows as Abono[];
  }

  return venta;
}
