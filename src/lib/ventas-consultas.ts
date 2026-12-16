import type { RowDataPacket } from 'mysql2';
import pool from '@/lib/db';
import { getSession } from '@/lib/auth';
import { tienePermiso } from '@/lib/permisos';
import { contiene, paginar } from '@/lib/paginar';
import type { Pagina } from '@/lib/pagina';
import { movimientosDelDia, type AbonoListado, type MovimientoDia } from '@/lib/ventas-lista';
import type { FiltrosVentas } from '@/lib/ventas-filtros';
import type { Venta } from '@/types';

// Consultas de la lista de Ventas. Solo las usa la página /ventas (servidor); no son acciones.

const puedeVer = async () => tienePermiso(await getSession(), 'ventas', 'ver');

const SALDO = `(v.total - COALESCE((SELECT SUM(ab.monto) FROM abonos ab WHERE ab.venta_id = v.id), 0))`;
// Misma regla que estadoPago() en lib/ventas-lista.ts.
const ESTADO_PAGO = `CASE
  WHEN v.estado = 'cancelada'     THEN 'cancelada'
  WHEN v.tipo_venta <> 'credito'  THEN 'pagada'
  WHEN ${SALDO} <= 0              THEN 'pagada'
  WHEN ${SALDO} >= v.total        THEN 'pendiente'
  ELSE 'parcial' END`;

const COLUMNAS_VENTA = `
  v.*, c.nombre AS cliente_nombre, u.nombre AS usuario_nombre,
  ${SALDO} AS saldo_pendiente,
  -- Lo abonado el día del último abono (hora de México, ver getDashboardStats): es el
  -- monto que la lista muestra junto a la fecha de ese último abono.
  (SELECT COALESCE(SUM(a2.monto), 0) FROM abonos a2
    WHERE a2.venta_id = v.id
      AND DATE(a2.creado_at - INTERVAL 6 HOUR) =
          (SELECT DATE(MAX(a3.creado_at) - INTERVAL 6 HOUR) FROM abonos a3 WHERE a3.venta_id = v.id)
  ) AS abonado_ultimo_dia`;

const JOINS_VENTA = `
  LEFT JOIN clientes c ON c.id = v.cliente_id
  JOIN usuarios u ON u.id = v.usuario_id`;

export async function listarVentas(f: FiltrosVentas): Promise<Pagina<Venta>> {
  if (!await puedeVer()) return { items: [], total: 0, pagina: 0 };
  const cond: string[] = [];
  const params: unknown[] = [];
  if (f.busqueda.trim()) {
    const q = contiene(f.busqueda);
    cond.push('(v.folio LIKE ? OR c.nombre LIKE ? OR u.nombre LIKE ?)');
    params.push(q, q, q);
  }
  if (f.metodos.length) { cond.push('v.metodo_pago IN (?)'); params.push(f.metodos); }
  if (f.estados.length) { cond.push(`${ESTADO_PAGO} IN (?)`); params.push(f.estados); }
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  // Más reciente primero según la última actividad (la venta o su último abono): un apartado
  // liquidado hoy sube al principio aunque se haya hecho hace semanas.
  const orden = `ORDER BY GREATEST(v.creado_at, COALESCE(v.ultimo_abono, v.creado_at)) DESC, v.id DESC`;

  return paginar<Venta>(
    `SELECT ${COLUMNAS_VENTA}
     FROM (SELECT v.id FROM ventas v ${JOINS_VENTA} ${where} ${orden} LIMIT ? OFFSET ?) pag
     JOIN ventas v ON v.id = pag.id ${JOINS_VENTA} ${orden}`,
    `SELECT COUNT(*) AS n FROM ventas v ${JOINS_VENTA} ${where}`,
    params, f.pagina,
  );
}

/** Cuántas ventas hay en total por método y por estado de pago (números de los filtros). */
export async function contarVentas(): Promise<{ metodos: Record<string, number>; estados: Record<string, number> }> {
  const metodos: Record<string, number> = {}, estados: Record<string, number> = {};
  if (!await puedeVer()) return { metodos, estados };
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT metodo, estado_pago, COUNT(*) AS n
     FROM (SELECT v.metodo_pago AS metodo, ${ESTADO_PAGO} AS estado_pago FROM ventas v) t
     GROUP BY metodo, estado_pago`
  );
  for (const r of rows) {
    if (r.metodo) metodos[r.metodo] = (metodos[r.metodo] ?? 0) + Number(r.n);
    estados[r.estado_pago] = (estados[r.estado_pago] ?? 0) + Number(r.n);
  }
  return { metodos, estados };
}

// ─── Abonos cobrados ──────────────────────────────────────────────────────────
// Un abono se muestra en el día en que se cobró, no en el de la venta original.
// `liquidacion`: el acumulado de abonos de la venta hasta este abono ya cubre el total.
const COLUMNAS_ABONO = `
  a.id, a.venta_id, a.tipo, v.folio, c.nombre AS cliente_nombre,
  a.monto, a.metodo_pago, u.nombre AS usuario_nombre,
  a.creado_at, v.creado_at AS venta_creado_at, v.estado = 'cancelada' AS venta_cancelada,
  a.tipo = 'abono' AND v.total <= (
    SELECT SUM(x.monto) FROM abonos x
    WHERE x.venta_id = a.venta_id AND (x.creado_at < a.creado_at OR (x.creado_at = a.creado_at AND x.id <= a.id))
  ) AS liquidacion`;

const DESDE_ABONOS = `
  FROM abonos a
  JOIN ventas v        ON v.id = a.venta_id
  LEFT JOIN clientes c ON c.id = v.cliente_id
  LEFT JOIN usuarios u ON u.id = a.usuario_id`;

const aAbono = (r: RowDataPacket) => ({
  ...r, monto: Number(r.monto),
  liquidacion: Boolean(Number(r.liquidacion)), venta_cancelada: Boolean(Number(r.venta_cancelada)),
}) as unknown as AbonoListado;

export async function listarAbonos(f: FiltrosVentas): Promise<Pagina<AbonoListado>> {
  if (!await puedeVer()) return { items: [], total: 0, pagina: 0 };
  const cond: string[] = [];
  const params: unknown[] = [];
  if (f.busqueda.trim()) {
    const q = contiene(f.busqueda);
    cond.push('(v.folio LIKE ? OR c.nombre LIKE ? OR u.nombre LIKE ?)');
    params.push(q, q, q);
  }
  if (f.metodos.length) { cond.push('a.metodo_pago IN (?)'); params.push(f.metodos); }
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';

  const r = await paginar<RowDataPacket>(
    `SELECT ${COLUMNAS_ABONO} ${DESDE_ABONOS} ${where} ORDER BY a.creado_at DESC, a.id DESC LIMIT ? OFFSET ?`,
    `SELECT COUNT(*) AS n ${DESDE_ABONOS} ${where}`,
    params, f.pagina,
  );
  return { ...r, items: r.items.map(aAbono) };
}

/** Todo lo que entró en un día de México, sin límite: el total del día tiene que ser exacto. */
export async function getMovimientosDia(f: FiltrosVentas): Promise<MovimientoDia[]> {
  if (!await puedeVer()) return [];
  // El día de México va de las 06:00 UTC a las 06:00 UTC del siguiente. Comparar así usa el índice.
  const enElDia = (col: string) => `${col} >= TIMESTAMP(?) + INTERVAL 6 HOUR AND ${col} < TIMESTAMP(?) + INTERVAL 30 HOUR`;
  const [[ventas], [abonos]] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `SELECT ${COLUMNAS_VENTA} FROM ventas v ${JOINS_VENTA} WHERE ${enElDia('v.creado_at')} ORDER BY v.creado_at, v.id`,
      [f.fecha, f.fecha]),
    pool.query<RowDataPacket[]>(
      `SELECT ${COLUMNAS_ABONO} ${DESDE_ABONOS} WHERE ${enElDia('a.creado_at')} ORDER BY a.creado_at, a.id`,
      [f.fecha, f.fecha]),
  ]);
  return movimientosDelDia(ventas as Venta[], abonos.map(aAbono), f);
}
