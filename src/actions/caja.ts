'use server';

import { revalidatePath } from 'next/cache';
import pool from '@/lib/db';
import { getSession } from '@/lib/auth';
import { tienePermiso } from '@/lib/permisos';
import { centavos, formatCurrency, todayLocal } from '@/lib/utils';
import type { RowDataPacket, ResultSetHeader } from 'mysql2';
import type { SesionCaja } from '@/types';

// ─── Tipos extendidos ─────────────────────────────────────────────────────────
export interface SesionCajaDetalle extends SesionCaja {
  usuario_nombre: string;
  /** Solo en getSesionesCaja. */
  cerrada_por_nombre?: string | null;
  total_ventas: number;
  monto_efectivo: number;
  monto_transferencia: number;
  monto_tarjeta: number;
  num_transacciones: number;
}

// ─── Sesión activa del usuario actual ────────────────────────────────────────
export async function getSesionAbierta(): Promise<SesionCaja | null> {
  const session = await getSession();
  if (!session) return null;
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT * FROM sesiones_caja WHERE usuario_id = ? AND estado = 'abierta' LIMIT 1`,
    [session.sub]
  );
  return (rows[0] as SesionCaja) ?? null;
}

// ─── Sesión activa con métricas completas ────────────────────────────────────
export async function getSesionAbiertaDetalle(): Promise<SesionCajaDetalle | null> {
  const session = await getSession();
  if (!session) return null;

  // total_ventas = dinero cobrado en la sesión (contado + abonos), no el
  // valor de lo vendido — una venta a crédito solo aporta lo que se ha
  // abonado, igual que en el dashboard (ver getDashboardStats/ByRange).
  const [rows] = await pool.query<RowDataPacket[]>(`
    SELECT
      sc.*,
      u.nombre                                                            AS usuario_nombre,
      COALESCE(SUM(CASE WHEN v.tipo_venta = 'contado' THEN v.total ELSE 0 END), 0)
        + COALESCE((SELECT SUM(a.monto) FROM abonos a WHERE a.sesion_caja_id = sc.id), 0)                                     AS total_ventas,
      COALESCE(SUM(CASE WHEN v.metodo_pago = 'efectivo'      THEN v.total ELSE 0 END), 0)
        + COALESCE((SELECT SUM(a.monto) FROM abonos a WHERE a.sesion_caja_id = sc.id AND a.metodo_pago = 'efectivo'), 0)      AS monto_efectivo,
      COALESCE(SUM(CASE WHEN v.metodo_pago = 'transferencia' THEN v.total ELSE 0 END), 0)
        + COALESCE((SELECT SUM(a.monto) FROM abonos a WHERE a.sesion_caja_id = sc.id AND a.metodo_pago = 'transferencia'), 0) AS monto_transferencia,
      COALESCE(SUM(CASE WHEN v.metodo_pago = 'tarjeta'       THEN v.total ELSE 0 END), 0)
        + COALESCE((SELECT SUM(a.monto) FROM abonos a WHERE a.sesion_caja_id = sc.id AND a.metodo_pago = 'tarjeta'), 0)       AS monto_tarjeta,
      COUNT(v.id)                                                        AS num_transacciones
    FROM sesiones_caja sc
    JOIN usuarios u ON u.id = sc.usuario_id
    LEFT JOIN ventas v ON v.sesion_caja_id = sc.id
    WHERE sc.usuario_id = ? AND sc.estado = 'abierta'
    GROUP BY sc.id
    LIMIT 1
  `, [session.sub]);

  if (rows.length > 0){
    const fecha = rows[0].fecha_apertura; // Asumiendo que es un objeto Date
    const fechaFormateada = fecha.toISOString().slice(0, 19).replace('T', ' ');

    if (rows[0].fecha_cierre) {
      const fechaCierre = rows[0].fecha_cierre;
      const fechaCierreFormateada = fechaCierre.toISOString().slice(0, 19).replace('T', ' ');
      rows[0].fecha_cierre = fechaCierreFormateada;
    }
    
    rows[0].fecha_apertura = fechaFormateada;
    
  }

  return (rows[0] as SesionCajaDetalle) ?? null;
}

// ─── Abrir caja ───────────────────────────────────────────────────────────────
export async function abrirCaja(saldoInicial: number) {
  const session = await getSession();
  if (!session) return { error: 'Sin sesión.' };
  if (!Number.isFinite(saldoInicial) || saldoInicial < 0) return { error: 'El saldo inicial no puede ser negativo.' };

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // Bloquea al usuario: con dos pestañas o un doble clic, la segunda espera y ve la caja ya abierta.
    await conn.query(`SELECT id FROM usuarios WHERE id = ? FOR UPDATE`, [session.sub]);
    const [abiertas] = await conn.query<RowDataPacket[]>(
      `SELECT id FROM sesiones_caja WHERE usuario_id = ? AND estado = 'abierta' LIMIT 1`, [session.sub]
    );
    if (abiertas[0]) {
      await conn.rollback();
      return { error: 'Ya tienes una caja abierta.', yaAbierta: true };
    }
    const [result] = await conn.query<ResultSetHeader>(
      `INSERT INTO sesiones_caja (usuario_id, saldo_inicial, saldo_final_esperado, estado)
       VALUES (?, ?, ?, 'abierta')`,
      [session.sub, saldoInicial, saldoInicial]
    );
    await conn.commit();
    revalidatePath('/caja');
    revalidatePath('/ventas/nueva');
    return { success: true, id: result.insertId };
  } catch (e) {
    await conn.rollback().catch(() => {});
    console.error(e);
    return { error: 'Error al abrir la caja. Vuelve a intentarlo.' };
  } finally {
    conn.release();
  }
}

// ─── Cerrar caja ──────────────────────────────────────────────────────────────
// Cada quien cierra la suya; un administrador puede cerrar la de cualquiera (cerrada_por guarda quién).
export async function cerrarCaja(sesionId: number, saldoDeclarado: number) {
  const session = await getSession();
  if (!session) return { error: 'Sin sesión.' };
  if (!Number.isFinite(saldoDeclarado) || saldoDeclarado < 0) return { error: 'Escribe el efectivo que tienes en caja.' };

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // Las ventas, abonos y devoluciones bloquean esta misma fila (bloquearCaja en ventas.ts): el
    // corte espera a las que van a medias y las siguientes ya encuentran la caja cerrada.
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT * FROM sesiones_caja WHERE id = ? FOR UPDATE`, [Number(sesionId)]
    );
    const sesion = rows[0] as SesionCaja | undefined;
    if (!sesion || (session.rol !== 'admin' && Number(sesion.usuario_id) !== Number(session.sub))) {
      await conn.rollback();
      return { error: 'Sesión no encontrada.' };
    }
    if (sesion.estado === 'cerrada') {
      await conn.rollback();
      // Reintento tras perder la respuesta: se regresa el mismo corte.
      if (centavos(Number(sesion.saldo_final_declarado)) === centavos(saldoDeclarado)) {
        return { success: true, esperado: Number(sesion.saldo_final_esperado), diferencia: Number(sesion.diferencia) };
      }
      return { error: `Esta caja ya se cerró con ${formatCurrency(Number(sesion.saldo_final_declarado))} declarados.` };
    }

    const [ventasRows] = await conn.query<RowDataPacket[]>(
      `SELECT COALESCE(SUM(total), 0) AS total_efectivo
       FROM ventas WHERE sesion_caja_id = ? AND metodo_pago = 'efectivo'`,
      [sesionId]
    );
    // Los abonos en efectivo cobrados durante esta sesión también cuentan como
    // efectivo esperado — una venta a crédito no aporta su total aquí (su
    // metodo_pago es NULL), solo lo que realmente se cobró vía abonos.
    const [abonosRows] = await conn.query<RowDataPacket[]>(
      `SELECT COALESCE(SUM(monto), 0) AS total_efectivo
       FROM abonos WHERE sesion_caja_id = ? AND metodo_pago = 'efectivo'`,
      [sesionId]
    );
    const esperadoCent = centavos(sesion.saldo_inicial)
      + centavos(ventasRows[0].total_efectivo) + centavos(abonosRows[0].total_efectivo);
    const esperado   = esperadoCent / 100;
    const diferencia = (centavos(saldoDeclarado) - esperadoCent) / 100;

    await conn.query(
      `UPDATE sesiones_caja
       SET estado = 'cerrada', fecha_cierre = NOW(),
           saldo_final_esperado = ?, saldo_final_declarado = ?, diferencia = ?, cerrada_por = ?
       WHERE id = ?`,
      [esperado, saldoDeclarado, diferencia, session.sub, sesionId]
    );
    await conn.commit();
    revalidatePath('/caja');
    revalidatePath('/ventas');
    return { success: true, esperado, diferencia };
  } catch (e) {
    await conn.rollback().catch(() => {});
    console.error(e);
    return { error: 'Error al cerrar la caja. Vuelve a intentarlo.' };
  } finally {
    conn.release();
  }
}

// ─── Todas las sesiones (admin) ───────────────────────────────────────────────
export async function getSesionesCaja(filtro?: {
  solo_hoy?: boolean;
}): Promise<SesionCajaDetalle[]> {
  const session = await getSession();
  if (!tienePermiso(session, 'caja', 'ver')) return [];

  const where = filtro?.solo_hoy
    ? `WHERE DATE(sc.fecha_apertura - INTERVAL 6 HOUR) = ?`
    // Las que siguen abiertas salen siempre, aunque tengan meses: hay que cerrarlas.
    : `WHERE sc.fecha_apertura >= DATE_SUB(NOW(), INTERVAL 30 DAY) OR sc.estado = 'abierta'`;

  const [rows] = await pool.query<RowDataPacket[]>(`
    SELECT
      sc.*,
      u.nombre                                                            AS usuario_nombre,
      (SELECT nombre FROM usuarios WHERE id = sc.cerrada_por)             AS cerrada_por_nombre,
      COALESCE(SUM(CASE WHEN v.tipo_venta = 'contado' THEN v.total ELSE 0 END), 0)
        + COALESCE((SELECT SUM(a.monto) FROM abonos a WHERE a.sesion_caja_id = sc.id), 0)                                     AS total_ventas,
      COALESCE(SUM(CASE WHEN v.metodo_pago = 'efectivo'      THEN v.total ELSE 0 END), 0)
        + COALESCE((SELECT SUM(a.monto) FROM abonos a WHERE a.sesion_caja_id = sc.id AND a.metodo_pago = 'efectivo'), 0)      AS monto_efectivo,
      COALESCE(SUM(CASE WHEN v.metodo_pago = 'transferencia' THEN v.total ELSE 0 END), 0)
        + COALESCE((SELECT SUM(a.monto) FROM abonos a WHERE a.sesion_caja_id = sc.id AND a.metodo_pago = 'transferencia'), 0) AS monto_transferencia,
      COALESCE(SUM(CASE WHEN v.metodo_pago = 'tarjeta'       THEN v.total ELSE 0 END), 0)
        + COALESCE((SELECT SUM(a.monto) FROM abonos a WHERE a.sesion_caja_id = sc.id AND a.metodo_pago = 'tarjeta'), 0)       AS monto_tarjeta,
      COUNT(v.id)                                                        AS num_transacciones
    FROM sesiones_caja sc
    JOIN usuarios u ON u.id = sc.usuario_id
    LEFT JOIN ventas v ON v.sesion_caja_id = sc.id
    ${where}
    GROUP BY sc.id
    ORDER BY sc.fecha_apertura DESC
  `, filtro?.solo_hoy ? [todayLocal()] : []);

  if (rows.length > 0){
    const fecha = rows[0].fecha_apertura; // Asumiendo que es un objeto Date
    const fechaFormateada = fecha.toISOString().slice(0, 19).replace('T', ' ');
    
    rows[0].fecha_apertura = fechaFormateada;
    
    if (rows[0].fecha_cierre) {
      const fechaCierre = rows[0].fecha_cierre;
      const fechaCierreFormateada = fechaCierre.toISOString().slice(0, 19).replace('T', ' ');
      rows[0].fecha_cierre = fechaCierreFormateada;
    }
  }

  return rows as SesionCajaDetalle[];
}

// ─── Resumen del día para el dashboard de caja ───────────────────────────────
export async function getResumenCajaHoy() {
  const session = await getSession();
  if (!tienePermiso(session, 'caja', 'ver')) return null;

  // "Hoy" es el día de México, no CURDATE(): MySQL está en UTC y desde las 18:00 ya es mañana
  // (mismo criterio que getDashboardStats).
  const hoy = todayLocal();

  // ingresos_totales = dinero cobrado hoy (contado + abonos), no valor
  // vendido — mismo criterio que total_ventas arriba y que el dashboard.
  const [resumen] = await pool.query<RowDataPacket[]>(`
    SELECT
      COUNT(DISTINCT sc.id)                                              AS total_cajas,
      SUM(CASE WHEN sc.estado = 'abierta'  THEN 1 ELSE 0 END)          AS cajas_abiertas,
      SUM(CASE WHEN sc.estado = 'cerrada'  THEN 1 ELSE 0 END)          AS cajas_cerradas,
      COALESCE(SUM(CASE WHEN v.tipo_venta = 'contado' THEN v.total ELSE 0 END), 0)
        + COALESCE((SELECT SUM(a.monto) FROM abonos a JOIN sesiones_caja sc2 ON sc2.id = a.sesion_caja_id WHERE DATE(sc2.fecha_apertura - INTERVAL 6 HOUR) = ?), 0) AS ingresos_totales,
      COALESCE(SUM(CASE WHEN v.metodo_pago = 'efectivo'      THEN v.total ELSE 0 END), 0)
        + COALESCE((SELECT SUM(a.monto) FROM abonos a JOIN sesiones_caja sc2 ON sc2.id = a.sesion_caja_id WHERE DATE(sc2.fecha_apertura - INTERVAL 6 HOUR) = ? AND a.metodo_pago = 'efectivo'), 0)      AS total_efectivo,
      COALESCE(SUM(CASE WHEN v.metodo_pago = 'transferencia' THEN v.total ELSE 0 END), 0)
        + COALESCE((SELECT SUM(a.monto) FROM abonos a JOIN sesiones_caja sc2 ON sc2.id = a.sesion_caja_id WHERE DATE(sc2.fecha_apertura - INTERVAL 6 HOUR) = ? AND a.metodo_pago = 'transferencia'), 0) AS total_transferencia,
      COALESCE(SUM(CASE WHEN v.metodo_pago = 'tarjeta'       THEN v.total ELSE 0 END), 0)
        + COALESCE((SELECT SUM(a.monto) FROM abonos a JOIN sesiones_caja sc2 ON sc2.id = a.sesion_caja_id WHERE DATE(sc2.fecha_apertura - INTERVAL 6 HOUR) = ? AND a.metodo_pago = 'tarjeta'), 0)       AS total_tarjeta,
      COUNT(v.id)                                                        AS num_ventas
    FROM sesiones_caja sc
    LEFT JOIN ventas v ON v.sesion_caja_id = sc.id
    WHERE DATE(sc.fecha_apertura - INTERVAL 6 HOUR) = ?
  `, Array(5).fill(hoy));

  return resumen[0] ?? null;
}
