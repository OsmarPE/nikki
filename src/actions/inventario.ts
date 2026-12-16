'use server';

import { revalidatePath } from 'next/cache';
import pool from '@/lib/db';
import { getSession } from '@/lib/auth';
import { puedeVerAlguno, tienePermiso } from '@/lib/permisos';
import type { RowDataPacket } from 'mysql2';
import type { MovimientoInventario } from '@/types';

export async function getMovimientos(productoId?: number): Promise<MovimientoInventario[]> {
  if (!puedeVerAlguno(await getSession(), 'inventario', 'productos')) return [];
  const where = productoId ? 'WHERE mi.producto_id = ?' : '';
  const params = productoId ? [productoId] : [];
  const [rows] = await pool.query<RowDataPacket[]>(`
    SELECT
      mi.*,
      COALESCE(p.nombre, '[Producto eliminado]') AS producto_nombre,
      COALESCE(u.nombre, '[Usuario eliminado]')   AS usuario_nombre
    FROM movimientos_inventario mi
    LEFT JOIN productos p ON p.id = mi.producto_id
    LEFT JOIN usuarios  u ON u.id = mi.usuario_id
    ${where}
    ORDER BY mi.creado_at DESC
    LIMIT 500
  `, params);
  return rows as MovimientoInventario[];
}

export interface MovimientoBatchLinea {
  producto_id: number;
  tipo: 'entrada' | 'salida';
  motivo: 'devolucion' | 'compra' | 'ajuste';
  cantidad: number;
}

// Registra N movimientos (uno por línea) como una sola operación atómica: si
// una línea falla (producto inexistente, stock insuficiente) se revierte todo
// el lote, no solo esa línea, para no dejar el Kardex a medias.
export async function registrarMovimientosBatch(data: {
  lineas: MovimientoBatchLinea[];
  referencia?: string;
  notas?: string;
}) {
  const session = await getSession();
  if (!session || !tienePermiso(session, 'inventario', 'crear')) return { error: 'Sin permiso.' };
  if (data.lineas.length === 0) return { error: 'Agrega al menos un producto.' };
  if (data.lineas.some(l => l.cantidad <= 0)) return { error: 'La cantidad debe ser mayor a 0.' };
  if (data.lineas.some(l => !['entrada', 'salida'].includes(l.tipo) || !['compra', 'devolucion', 'ajuste'].includes(l.motivo))) {
    return { error: 'Tipo o motivo de movimiento inválido.' };
  }
  // Una salida manual baja piezas sin venta de por medio: solo la registra un admin,
  // siempre como "ajuste" y con el motivo escrito en Notas (queda a la vista en la lista).
  if (data.lineas.some(l => l.tipo === 'salida')) {
    if (session.rol !== 'admin') return { error: 'Solo un administrador puede registrar salidas de inventario.' };
    if (data.lineas.some(l => l.tipo === 'salida' && l.motivo !== 'ajuste')) {
      return { error: 'Las salidas manuales solo pueden ser por ajuste.' };
    }
    if ((data.notas?.trim().length ?? 0) < 3) return { error: 'Escribe en Notas el motivo de la salida.' };
  }
  // Toda compra llega con nota del proveedor: su folio es obligatorio.
  const referencia = data.referencia?.trim() || null;
  if (!referencia && data.lineas.some(l => l.tipo === 'entrada' && l.motivo === 'compra')) {
    return { error: 'El folio de la nota es obligatorio en las entradas por compra.' };
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Bloquea la fila de cada producto (no todo el historial de movimientos)
    // para evitar carreras con movimientos concurrentes de los mismos
    // productos. Se ordena por producto_id antes de tomar los locks para que
    // dos lotes concurrentes con productos en común los bloqueen siempre en
    // el mismo orden y no se produzca un deadlock cruzado entre ambos.
    const ordenadas = [...data.lineas].sort((a, b) => a.producto_id - b.producto_id);

    for (const linea of ordenadas) {
      const [pRows] = await conn.query<RowDataPacket[]>(
        `SELECT nombre, stock FROM productos WHERE id = ? FOR UPDATE`,
        [linea.producto_id]
      );
      if (!pRows[0]) {
        await conn.rollback();
        return { error: `Producto #${linea.producto_id} no encontrado.` };
      }
      const stockActual = Number(pRows[0].stock);

      if (linea.tipo === 'salida' && stockActual < linea.cantidad) {
        await conn.rollback();
        return { error: `Stock insuficiente para "${pRows[0].nombre}". Disponible: ${stockActual}` };
      }

      await conn.query(
        `INSERT INTO movimientos_inventario (producto_id, tipo, motivo, cantidad, usuario_id, referencia, notas)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [linea.producto_id, linea.tipo, linea.motivo, linea.cantidad,
         session.sub, referencia, data.notas ?? null]
      );

      const delta = linea.tipo === 'entrada' ? linea.cantidad : -linea.cantidad;
      await conn.query(`UPDATE productos SET stock = stock + ? WHERE id = ?`, [delta, linea.producto_id]);
    }

    await conn.commit();
    revalidatePath('/inventario');
    revalidatePath('/productos');
    return { success: true, registrados: data.lineas.length };
  } catch (e) {
    await conn.rollback();
    console.error(e);
    return { error: 'Error al registrar los movimientos.' };
  } finally {
    conn.release();
  }
}

// Solo revierte movimientos manuales (compra/ajuste/devolución). Los de
// motivo='venta' quedan intocables: son los únicos que genera el flujo de
// venta (ver actions/ventas.ts) y borrarlos dejaría el Kardex desincronizado
// de la venta, que seguiría existiendo con su ingreso registrado. Igual las
// devoluciones de una nota cancelada: esas piezas ya regresaron de verdad.
// Solo admin: borrar una entrada baja piezas, igual que una salida manual.
export async function eliminarMovimiento(id: number) {
  const session = await getSession();
  if (session?.rol !== 'admin') return { error: 'Solo un administrador puede eliminar movimientos.' };

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [movRows] = await conn.query<RowDataPacket[]>(
      `SELECT producto_id, tipo, cantidad, motivo, referencia FROM movimientos_inventario WHERE id = ? FOR UPDATE`,
      [id]
    );
    const mov = movRows[0];
    if (!mov) {
      await conn.rollback();
      return { error: 'Movimiento no encontrado.' };
    }
    if (mov.motivo === 'venta') {
      await conn.rollback();
      return { error: 'No se pueden eliminar movimientos de venta.' };
    }
    if (mov.motivo === 'devolucion' && mov.referencia) {
      const [notas] = await conn.query<RowDataPacket[]>(
        `SELECT id FROM ventas WHERE folio = ? AND estado = 'cancelada'`, [mov.referencia]
      );
      if (notas[0]) {
        await conn.rollback();
        return { error: `Estas piezas regresaron al cancelar la nota ${mov.referencia}. Si el conteo no cuadra, registra una salida por ajuste.` };
      }
    }

    const [pRows] = await conn.query<RowDataPacket[]>(
      `SELECT stock FROM productos WHERE id = ? FOR UPDATE`,
      [mov.producto_id]
    );
    if (!pRows[0]) {
      await conn.rollback();
      return { error: 'Producto no encontrado.' };
    }
    const stockActual = Number(pRows[0].stock);

    // Revertir es aplicar el delta contrario al que se aplicó al registrarlo.
    const revertDelta = mov.tipo === 'entrada' ? -Number(mov.cantidad) : Number(mov.cantidad);
    const stockNuevo  = stockActual + revertDelta;

    if (stockNuevo < 0) {
      await conn.rollback();
      return { error: `No se puede eliminar: el stock quedaría en ${stockNuevo} porque ya hubo movimientos posteriores. Disponible actual: ${stockActual}.` };
    }

    await conn.query(`DELETE FROM movimientos_inventario WHERE id = ?`, [id]);
    await conn.query(`UPDATE productos SET stock = stock + ? WHERE id = ?`, [revertDelta, mov.producto_id]);

    await conn.commit();
    revalidatePath('/inventario');
    revalidatePath('/productos');
    return { success: true };
  } catch (e) {
    await conn.rollback();
    console.error(e);
    return { error: 'Error al eliminar el movimiento.' };
  } finally {
    conn.release();
  }
}
