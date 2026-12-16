import type { RowDataPacket } from 'mysql2';
import pool from '@/lib/db';
import { getSession } from '@/lib/auth';
import { puedeVerAlguno } from '@/lib/permisos';
import { contiene, paginar } from '@/lib/paginar';
import type { Pagina } from '@/lib/pagina';
import type { MovimientoInventario } from '@/types';

// Lecturas de movimientos para las páginas (servidor); no son acciones.

const puedeVer = async () => puedeVerAlguno(await getSession(), 'inventario', 'productos');

const COLUMNAS = `
  mi.*,
  COALESCE(p.nombre, '[Producto eliminado]') AS producto_nombre,
  COALESCE(u.nombre, '[Usuario eliminado]')  AS usuario_nombre`;
const DESDE = `
  FROM movimientos_inventario mi
  LEFT JOIN productos p ON p.id = mi.producto_id
  LEFT JOIN usuarios  u ON u.id = mi.usuario_id`;

/** Movimientos de todos los productos, del más reciente al más viejo. */
export async function listarMovimientos(busqueda: string, pagina: number): Promise<Pagina<MovimientoInventario>> {
  if (!await puedeVer()) return { items: [], total: 0, pagina: 0 };
  const where = busqueda.trim() ? `WHERE COALESCE(p.nombre, '[Producto eliminado]') LIKE ?` : '';
  return paginar<MovimientoInventario>(
    `SELECT ${COLUMNAS} ${DESDE} ${where} ORDER BY mi.creado_at DESC, mi.id DESC LIMIT ? OFFSET ?`,
    `SELECT COUNT(*) AS n ${DESDE} ${where}`,
    where ? [contiene(busqueda)] : [], pagina,
  );
}

/** Historial completo de un producto. */
export async function getMovimientosProducto(productoId: number): Promise<MovimientoInventario[]> {
  if (!await puedeVer()) return [];
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT ${COLUMNAS} ${DESDE} WHERE mi.producto_id = ? ORDER BY mi.creado_at DESC, mi.id DESC`, [productoId]
  );
  return rows as MovimientoInventario[];
}
