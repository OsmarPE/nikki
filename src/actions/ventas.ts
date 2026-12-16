'use server';

import { revalidatePath } from 'next/cache';
import pool from '@/lib/db';
import { getSession } from '@/lib/auth';
import { calcularCarrito } from '@/lib/promocion';
import { centavos, todayLocal, monthStartLocal } from '@/lib/utils';
import { esClaveOperacion } from '@/lib/clave-operacion';
import { tienePermiso } from '@/lib/permisos';
import type { RowDataPacket, ResultSetHeader, PoolConnection } from 'mysql2/promise';
import type { Venta, Producto, Cliente } from '@/types';
import { validarOpciones, type ExportVentasOpciones } from '@/lib/export-ventas';
import { randomBytes } from 'crypto';
import { tokenNota } from '@/lib/nota-publica';

// FIX: usa crypto.randomBytes en vez de Math.random para evitar colisiones de folio
function generarFolio(): string {
  // Usar zona local (México) para que el folio refleje el día correcto del vendedor
  const date = new Date()
    .toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' })
    .replace(/-/g, '');
  const rand = randomBytes(3).toString('hex').toUpperCase();
  return `VTA-${date}-${rand}`;
}

const pesos = (n: number) => `$${Number(n).toFixed(2)}`;
const METODOS_PAGO = ['efectivo', 'transferencia', 'tarjeta'] as const;
const esId = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0;

/**
 * Bloquea la caja de quien cobra hasta que termine la transacción. Así cerrarCaja (que bloquea la
 * misma fila) espera a que entre la venta, o la venta espera y se encuentra la caja ya cerrada:
 * nunca queda dinero fuera del corte. Siempre es el PRIMER bloqueo de la transacción (caja → nota →
 * productos), para que dos operaciones no se traben entre sí.
 */
async function bloquearCaja(conn: PoolConnection, cajaId: number, usuarioId: string): Promise<boolean> {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT estado FROM sesiones_caja WHERE id = ? AND usuario_id = ? FOR UPDATE`, [cajaId, usuarioId]
  );
  return rows[0]?.estado === 'abierta';
}
const CAJA_CERRADA = 'Tu caja ya no está abierta. Ábrela de nuevo para continuar.';

/**
 * Respuesta para un error inesperado. Si ocurrió durante el commit no se sabe si quedó guardado:
 * `incierto` le dice al cliente que reintente con la misma clave en vez de empezar de nuevo.
 */
async function fallo(conn: PoolConnection, e: unknown, error: string, enCommit: boolean) {
  await conn.rollback().catch(() => {}); // la conexión puede estar caída
  console.error(e);
  return { error, incierto: enCommit };
}
const esClaveRepetida = (e: unknown) => {
  const err = e as { code?: string; message?: string };
  return err.code === 'ER_DUP_ENTRY' && !!err.message?.includes('_clave');
};

type ResultadoVenta =
  | { error: string; incierto?: boolean; preciosActuales?: PrecioActual[] }
  | {
      error?: undefined; incierto?: undefined; preciosActuales?: undefined;
      success: true; yaRegistrada?: boolean;
      ventaId: number; folio: string; folioSustituido: string | null; tokenNota: string;
    };
type ResultadoAbono =
  | { error: string; incierto?: boolean }
  | { error?: undefined; incierto?: undefined; success: true; yaRegistrado?: boolean; monto: number; saldo_pendiente: number };

/** Venta que ya quedó registrada con esta clave, con la misma forma que regresa procesarVenta. */
async function ventaYaRegistrada(
  conn: PoolConnection, clave: string, usuarioId: string, totalEsperado: number,
): Promise<ResultadoVenta | null> {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT v.id, v.folio, v.total, vv.folio AS folio_sustituido
     FROM ventas v LEFT JOIN ventas vv ON vv.id = v.sustituye_a
     WHERE v.clave_operacion = ? AND v.usuario_id = ?`,
    [clave, usuarioId]
  );
  const v = rows[0];
  if (!v) return null;
  if (centavos(v.total) !== centavos(totalEsperado)) {
    return { error: `La venta anterior sí quedó registrada (folio ${v.folio}, ${pesos(v.total)}). Revísala en Ventas.` };
  }
  const ventaId = Number(v.id);
  return {
    success: true, yaRegistrada: true, ventaId, folio: String(v.folio),
    folioSustituido: (v.folio_sustituido as string | null) ?? null, tokenNota: tokenNota(ventaId),
  };
}

/**
 * Regresa al inventario las piezas de una nota (cancelada o sustituida): suma el stock y deja un
 * movimiento de entrada 'devolucion' con el folio de la nota, igual que una devolución manual.
 * Corre dentro de la transacción de quien la llama, con la fila de la venta ya bloqueada.
 */
async function devolverPiezasDeNota(
  conn: PoolConnection, venta: { id: number; folio: string }, usuarioId: string | number, nota: string,
): Promise<number> {
  const [detalles] = await conn.query<RowDataPacket[]>(
    `SELECT producto_id, SUM(cantidad) AS cantidad FROM detalles_ventas WHERE venta_id = ? GROUP BY producto_id ORDER BY producto_id`,
    [venta.id]
  );
  let piezas = 0;
  for (const d of detalles) {
    const cantidad = Number(d.cantidad);
    if (cantidad <= 0) continue;
    await conn.query(`UPDATE productos SET stock = stock + ? WHERE id = ?`, [cantidad, d.producto_id]);
    await conn.query(
      `INSERT INTO movimientos_inventario (producto_id, tipo, motivo, cantidad, usuario_id, referencia, notas)
       VALUES (?, 'entrada', 'devolucion', ?, ?, ?, ?)`,
      [d.producto_id, cantidad, usuarioId, venta.folio, nota]
    );
    piezas += cantidad;
  }
  return piezas;
}

/** Lo que el wizard necesita para refrescar el carrito cuando un precio cambió a media venta. */
export type PrecioActual = Pick<Producto, 'id' | 'precio' | 'precio_descuento' | 'marca_nombre'>;

/**
 * Registra una venta. Del navegador solo se aceptan ids y cantidades: precios, marca (que decide
 * la promoción), stock y `activo` se leen de la base, con las filas bloqueadas.
 */
export async function procesarVenta(input: {
  /** Identifica esta venta: al reintentar con la misma clave no se registra dos veces. */
  clave: string;
  lineas: { producto_id: number; cantidad: number }[];
  /**
   * Total que vio el vendedor. Si no coincide con el calculado aquí (cambió un precio mientras
   * capturaba), no se cobra: se regresan los precios actuales para que lo revise.
   */
  totalEsperado: number;
  metodo_pago?: 'efectivo' | 'transferencia' | 'tarjeta';
  tipo_venta?: 'contado' | 'credito';
  cliente_id?: number | null;
  sesion_caja_id: number;
  productosConDescuento?: number[];
  descuentoGlobalPorcentaje?: number | null;
  abonoInicial?: { monto: number; metodo_pago: 'efectivo' | 'transferencia' | 'tarjeta' } | null;
  /**
   * Cambiar productos de un apartado: id de la nota que esta reemplaza. En la misma transacción
   * la nota vieja se cancela, sus piezas regresan al inventario y sus abonos pasan a la nueva
   * (con su fecha, método y caja originales: ese dinero ya se cobró y ya está en su corte).
   */
  sustituyeA?: number | null;
}): Promise<ResultadoVenta> {
  const session = await getSession();
  if (!session) return { error: 'Sin sesión.' };

  const tipoVenta = input.tipo_venta ?? 'contado';
  const sustituyeA = input.sustituyeA ?? null;
  if (sustituyeA != null) {
    if (!tienePermiso(session, 'ventas', 'editar')) {
      return { error: 'No tienes permiso para cambiar notas (Ventas › Editar).' };
    }
    if (tipoVenta !== 'credito') return { error: 'Solo se pueden cambiar apartados (ventas a crédito).' };
  } else if (!tienePermiso(session, 'ventas', 'crear')) {
    return { error: 'No tienes permiso para registrar ventas (Ventas › Crear).' };
  }
  if (tipoVenta !== 'contado' && tipoVenta !== 'credito') return { error: 'Tipo de venta inválido.' };
  if (tipoVenta === 'credito' && !input.cliente_id) {
    return { error: 'Una venta a crédito requiere seleccionar un cliente.' };
  }
  if (tipoVenta === 'contado' && !METODOS_PAGO.includes(input.metodo_pago!)) {
    return { error: 'Selecciona un método de pago.' };
  }
  if (!esClaveOperacion(input.clave) || !esId(input.sesion_caja_id) || (input.cliente_id != null && !esId(input.cliente_id))
    || (sustituyeA != null && !esId(sustituyeA))) {
    return { error: 'Datos de la venta inválidos.' };
  }
  const pctGlobal = input.descuentoGlobalPorcentaje;
  if (pctGlobal != null && (!Number.isInteger(pctGlobal) || pctGlobal < 1 || pctGlobal > 100)) {
    return { error: 'El descuento adicional debe ser un número entero entre 1 y 100.' };
  }

  if (!Array.isArray(input.lineas) || input.lineas.length === 0) return { error: 'El carrito está vacío.' };
  // Una entrada por producto (si viene repetido se suma), para validar el stock contra el total
  // de piezas. El Map conserva el orden del carrito, que decide a qué líneas va la promoción.
  const cantidades = new Map<number, number>();
  for (const l of input.lineas) {
    if (!esId(l?.producto_id)) return { error: 'Hay un producto inválido en el carrito.' };
    if (!Number.isSafeInteger(l.cantidad) || l.cantidad <= 0) {
      return { error: 'Las cantidades deben ser números enteros mayores a 0.' };
    }
    cantidades.set(l.producto_id, (cantidades.get(l.producto_id) ?? 0) + l.cantidad);
  }

  let abonoInicial: { monto: number; metodo_pago: (typeof METODOS_PAGO)[number] } | null = null;
  if (input.abonoInicial) {
    const { monto, metodo_pago } = input.abonoInicial;
    if (tipoVenta !== 'credito') return { error: 'Solo una venta a crédito lleva abono inicial.' };
    if (!Number.isFinite(monto) || centavos(monto) <= 0) return { error: 'El abono inicial debe ser mayor a 0.' };
    if (!METODOS_PAGO.includes(metodo_pago)) return { error: 'Método de pago del abono inválido.' };
    abonoInicial = { monto: centavos(monto) / 100, metodo_pago };
  }

  const conn = await pool.getConnection();
  let enCommit = false;
  try {
    await conn.beginTransaction();

    const cajaAbierta = await bloquearCaja(conn, input.sesion_caja_id, session.sub);
    // Antes de revisar la caja: un reintento vale aunque la caja se haya cerrado entre tanto.
    const previa = await ventaYaRegistrada(conn, input.clave, session.sub, input.totalEsperado);
    if (previa) {
      await conn.rollback();
      return previa;
    }
    if (!cajaAbierta) {
      await conn.rollback();
      return { error: CAJA_CERRADA };
    }

    const folio = generarFolio();

    // Cambiar productos: primero se cancela la nota vieja y sus piezas regresan al inventario,
    // así la nota nueva puede volver a llevar las mismas (o algunas de ellas).
    let notaVieja: { id: number; folio: string } | null = null;
    let abonado = 0;
    const enNotaVieja = new Set<number>();
    if (sustituyeA != null) {
      const [vRows] = await conn.query<RowDataPacket[]>(
        `SELECT id, folio, tipo_venta, estado FROM ventas WHERE id = ? FOR UPDATE`,
        [sustituyeA]
      );
      const vieja = vRows[0];
      if (!vieja || vieja.tipo_venta !== 'credito' || vieja.estado !== 'activa') {
        await conn.rollback();
        return { error: 'La nota a cambiar no existe, no es un apartado o ya fue cancelada.' };
      }
      const [abRows] = await conn.query<RowDataPacket[]>(
        `SELECT COALESCE(SUM(monto), 0) AS abonado FROM abonos WHERE venta_id = ?`,
        [sustituyeA]
      );
      abonado = Number(abRows[0]?.abonado ?? 0);
      const [detRows] = await conn.query<RowDataPacket[]>(
        `SELECT DISTINCT producto_id FROM detalles_ventas WHERE venta_id = ?`, [sustituyeA]
      );
      for (const d of detRows) enNotaVieja.add(Number(d.producto_id));
      // Las piezas de las dos notas, en un solo bloqueo ordenado (mismo motivo que abajo).
      await conn.query(
        `SELECT id FROM productos WHERE id IN (?) ORDER BY id FOR UPDATE`,
        [[...new Set([...enNotaVieja, ...cantidades.keys()])]]
      );
      notaVieja = { id: Number(vieja.id), folio: String(vieja.folio) };
      await devolverPiezasDeNota(conn, notaVieja, session.sub, `Cambio de productos: nota nueva ${folio}`);
    }

    // Bloquea los productos (siempre en orden de id, para que dos ventas cruzadas no se traben
    // entre sí) y calcula el carrito con los precios de la base.
    const [prodRows] = await conn.query<RowDataPacket[]>(
      `SELECT p.id, p.nombre, p.precio, p.precio_descuento, p.activo, p.stock,
              (SELECT m.nombre FROM marcas m WHERE m.id = p.marca_id) AS marca_nombre
       FROM productos p WHERE p.id IN (?) ORDER BY p.id FOR UPDATE`,
      [[...cantidades.keys()]]
    );
    const productos = new Map(prodRows.map(p => [Number(p.id), p as Producto]));
    const lineas: { producto: Producto; cantidad: number }[] = [];
    for (const [id, cantidad] of cantidades) {
      const producto = productos.get(id);
      if (!producto) {
        await conn.rollback();
        return { error: 'Uno de los productos del carrito ya no existe.' };
      }
      // Al cambiar un apartado, sus piezas se pueden conservar aunque ya no estén en el catálogo.
      if (!producto.activo && !enNotaVieja.has(id)) {
        await conn.rollback();
        return { error: `"${producto.nombre}" ya no está en el catálogo. Quítalo del carrito.` };
      }
      lineas.push({ producto, cantidad });
    }

    const { items, total, descuento_global_porcentaje, descuento_global_monto } = calcularCarrito(
      lineas, input.productosConDescuento ?? [], pctGlobal ?? null,
    );
    if (centavos(total) !== centavos(input.totalEsperado)) {
      await conn.rollback();
      const preciosActuales: PrecioActual[] = lineas.map(({ producto: p }) => ({
        id: p.id, precio: p.precio, precio_descuento: p.precio_descuento, marca_nombre: p.marca_nombre,
      }));
      return {
        error: `Cambiaron los precios mientras capturabas: el total ahora es ${pesos(total)}. Revísalo y vuelve a confirmar.`,
        preciosActuales,
      };
    }
    if (centavos(abonado) + centavos(abonoInicial?.monto ?? 0) > centavos(total)) {
      await conn.rollback();
      if (!notaVieja) return { error: 'El abono inicial no puede ser mayor al total de la venta.' };
      return {
        error: `El total de la nota nueva (${pesos(total)}) es menor a lo que la clienta ya abonó `
          + `(${pesos(abonado)}${abonoInicial ? ` + ${pesos(abonoInicial.monto)} de hoy` : ''}).`,
      };
    }

    for (const item of items) {
      const stock = Number(item.producto.stock ?? 0);
      if (stock < item.cantidad) {
        await conn.rollback();
        return { error: `Stock insuficiente para "${item.producto.nombre}". Disponible: ${stock}` };
      }
    }

    const metodoPago = tipoVenta === 'credito' ? null : (input.metodo_pago ?? null);

    // Insertar venta
    const [ventaResult] = await conn.query<ResultSetHeader>(
      `INSERT INTO ventas (folio, cliente_id, usuario_id, sesion_caja_id, tipo_venta, total, descuento_porcentaje, descuento_monto, metodo_pago, sustituye_a, clave_operacion)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        folio, input.cliente_id ?? null, session.sub, input.sesion_caja_id, tipoVenta,
        total, descuento_global_porcentaje, descuento_global_monto, metodoPago, notaVieja?.id ?? null, input.clave,
      ]
    );
    const ventaId = ventaResult.insertId;

    if (notaVieja) {
      // Los abonos pasan tal cual a la nota nueva; el trigger de `abonos` recalcula
      // `ultimo_abono` de las dos notas.
      await conn.query(`UPDATE abonos SET venta_id = ? WHERE venta_id = ?`, [ventaId, notaVieja.id]);
      await conn.query(
        `UPDATE ventas
         SET estado = 'cancelada', cancelada_at = NOW(), cancelada_por = ?,
             motivo_cancelacion = 'Cambio de productos', sustituida_por = ?
         WHERE id = ?`,
        [session.sub, ventaId, notaVieja.id]
      );
    }

    // Insertar detalles y movimientos de inventario
    for (const item of items) {
      await conn.query(
        `INSERT INTO detalles_ventas (venta_id, producto_id, cantidad, precio_unitario, descuento_aplicado, subtotal)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [ventaId, item.producto.id, item.cantidad, item.precio_unitario, item.descuento_aplicado, item.subtotal]
      );
      await conn.query(
        `INSERT INTO movimientos_inventario (producto_id, tipo, motivo, cantidad, usuario_id, referencia)
         VALUES (?, 'salida', 'venta', ?, ?, ?)`,
        [item.producto.id, item.cantidad, session.sub, folio]
      );
      await conn.query(
        `UPDATE productos SET stock = stock - ? WHERE id = ?`,
        [item.cantidad, item.producto.id]
      );
    }

    // Actualizar saldo esperado en sesión de caja (solo contado en efectivo:
    // una venta a crédito no mete a caja el total, solo lo que realmente se
    // cobre vía abonos).
    if (tipoVenta === 'contado' && metodoPago === 'efectivo') {
      await conn.query(
        `UPDATE sesiones_caja
         SET saldo_final_esperado = saldo_final_esperado + ?
         WHERE id = ?`,
        [total, input.sesion_caja_id]
      );
    }

    // Abono inicial opcional en una venta a crédito (no hay enganche mínimo,
    // pero el vendedor puede cobrar algo al momento de la venta).
    if (abonoInicial) {
      await conn.query(
        `INSERT INTO abonos (venta_id, monto, metodo_pago, usuario_id, sesion_caja_id)
         VALUES (?, ?, ?, ?, ?)`,
        [ventaId, abonoInicial.monto, abonoInicial.metodo_pago, session.sub, input.sesion_caja_id]
      );
      if (abonoInicial.metodo_pago === 'efectivo') {
        await conn.query(
          `UPDATE sesiones_caja SET saldo_final_esperado = saldo_final_esperado + ? WHERE id = ?`,
          [abonoInicial.monto, input.sesion_caja_id]
        );
      }
    }

    enCommit = true;
    await conn.commit();
    revalidatePath('/ventas');
    revalidatePath('/dashboard');
    if (notaVieja) {
      revalidatePath(`/ventas/${notaVieja.id}`);
      revalidatePath('/cuentas-por-cobrar');
      revalidatePath('/productos');
      revalidatePath('/inventario');
    }
    return { success: true, ventaId, folio, folioSustituido: notaVieja?.folio ?? null, tokenNota: tokenNota(ventaId) };
  } catch (e) {
    if (esClaveRepetida(e)) {
      await conn.rollback();
      const previa = await ventaYaRegistrada(conn, input.clave, session.sub, input.totalEsperado);
      if (previa) return previa;
    }
    return fallo(conn, e, 'Error al procesar la venta.', enCommit);
  } finally {
    conn.release();
  }
}

/** Abono que ya quedó registrado con esta clave. Puede diferir de lo que se reintentó: se informa el monto. */
async function abonoYaRegistrado(
  conn: PoolConnection, clave: string, usuarioId: string, ventaId: number,
): Promise<ResultadoAbono | null> {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT a.monto, v.total - (SELECT SUM(a2.monto) FROM abonos a2 WHERE a2.venta_id = v.id) AS saldo
     FROM abonos a JOIN ventas v ON v.id = a.venta_id
     WHERE a.clave_operacion = ? AND a.usuario_id = ? AND a.venta_id = ?`,
    [clave, usuarioId, ventaId]
  );
  return rows[0]
    ? { success: true, yaRegistrado: true, monto: Number(rows[0].monto), saldo_pendiente: Number(rows[0].saldo) }
    : null;
}

export async function registrarAbono(input: {
  /** Identifica este abono: al reintentar con la misma clave no se cobra dos veces. */
  clave: string;
  venta_id: number;
  monto: number;
  metodo_pago: 'efectivo' | 'transferencia' | 'tarjeta';
  sesion_caja_id: number;
}): Promise<ResultadoAbono> {
  const session = await getSession();
  if (!session) return { error: 'Sin sesión.' };
  if (!tienePermiso(session, 'ventas', 'crear')) return { error: 'Sin permiso para registrar abonos.' };
  if (!Number.isFinite(input.monto) || centavos(input.monto) <= 0) return { error: 'El monto debe ser mayor a 0.' };
  if (!METODOS_PAGO.includes(input.metodo_pago)) return { error: 'Selecciona un método de pago.' };
  if (!esClaveOperacion(input.clave) || !esId(input.venta_id) || !esId(input.sesion_caja_id)) {
    return { error: 'Datos del abono inválidos.' };
  }
  const monto = centavos(input.monto) / 100;

  const conn = await pool.getConnection();
  let enCommit = false;
  try {
    await conn.beginTransaction();

    const cajaAbierta = await bloquearCaja(conn, input.sesion_caja_id, session.sub);
    const previo = await abonoYaRegistrado(conn, input.clave, session.sub, input.venta_id);
    if (previo) {
      await conn.rollback();
      return previo;
    }
    if (!cajaAbierta) {
      await conn.rollback();
      return { error: CAJA_CERRADA };
    }

    // Bloquea la fila de la venta para serializar abonos concurrentes sobre
    // la misma venta (evita que dos abonos simultáneos rebasen el saldo).
    const [ventaRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, tipo_venta, estado, total FROM ventas WHERE id = ? FOR UPDATE`,
      [input.venta_id]
    );
    const venta = ventaRows[0];
    if (!venta || venta.tipo_venta !== 'credito') {
      await conn.rollback();
      return { error: 'La venta no existe o no es a crédito.' };
    }
    if (venta.estado === 'cancelada') {
      await conn.rollback();
      return { error: 'Esta nota está cancelada; ya no recibe abonos.' };
    }

    const [abonadoRows] = await conn.query<RowDataPacket[]>(
      `SELECT COALESCE(SUM(monto), 0) AS abonado FROM abonos WHERE venta_id = ?`,
      [input.venta_id]
    );
    // En centavos: restar pesos con decimales deja residuos (200.20 - 100 = 100.19999…) y
    // rechazaba el abono que liquida exacto.
    const saldoPendiente = (centavos(venta.total) - centavos(abonadoRows[0]?.abonado ?? 0)) / 100;
    if (centavos(monto) > centavos(saldoPendiente)) {
      await conn.rollback();
      return { error: `El abono no puede exceder el saldo pendiente (${pesos(saldoPendiente)}).` };
    }

    await conn.query(
      `INSERT INTO abonos (venta_id, monto, metodo_pago, usuario_id, sesion_caja_id, clave_operacion)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [input.venta_id, monto, input.metodo_pago, session.sub, input.sesion_caja_id, input.clave]
    );

    if (input.metodo_pago === 'efectivo') {
      await conn.query(
        `UPDATE sesiones_caja SET saldo_final_esperado = saldo_final_esperado + ? WHERE id = ?`,
        [monto, input.sesion_caja_id]
      );
    }

    enCommit = true;
    await conn.commit();
    revalidatePath('/ventas');
    revalidatePath(`/ventas/${input.venta_id}`);
    revalidatePath('/dashboard');
    revalidatePath('/caja');
    revalidatePath('/cuentas-por-cobrar');
    return { success: true, monto, saldo_pendiente: (centavos(saldoPendiente) - centavos(monto)) / 100 };
  } catch (e) {
    if (esClaveRepetida(e)) {
      await conn.rollback();
      const previo = await abonoYaRegistrado(conn, input.clave, session.sub, input.venta_id);
      if (previo) return previo;
    }
    return fallo(conn, e, 'Error al registrar el abono.', enCommit);
  } finally {
    conn.release();
  }
}

// ─── Cancelar nota (por ahora solo apartados) ─────────────────────────────────
// Apartado vencido o nota que salió mal: la nota queda en el historial como
// cancelada y sus piezas regresan al inventario. Lo abonado se queda en la tienda,
// salvo que quien cancela marque `devolucion`: entonces se registra como una fila
// de `abonos` con tipo 'devolucion' y monto negativo en SU caja abierta, así el
// corte y los ingresos (que suman abonos.monto) la restan solos. Una nota ya
// liquidada no se cancela (la clienta ya se llevó sus piezas); si salió mal, se cambia.

export async function cancelarVenta(
  ventaId: number,
  motivo: string,
  devolucion?: { monto: number; metodo_pago: 'efectivo' | 'transferencia' | 'tarjeta'; sesion_caja_id: number } | null,
) {
  const session = await getSession();
  if (!session) return { error: 'Sin sesión.' };
  if (!tienePermiso(session, 'ventas', 'editar')) {
    return { error: 'No tienes permiso para cancelar notas (Ventas › Editar).' };
  }
  const motivoLimpio = String(motivo ?? '').trim().slice(0, 255);
  if (motivoLimpio.length < 3) return { error: 'Escribe el motivo de la cancelación.' };
  if (devolucion) {
    if (!Number.isFinite(devolucion.monto) || centavos(devolucion.monto) <= 0) {
      return { error: 'El monto a devolver debe ser mayor a 0.' };
    }
    if (!METODOS_PAGO.includes(devolucion.metodo_pago)) return { error: 'Método de devolución inválido.' };
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // La devolución sale de la caja abierta de quien la entrega.
    const cajaAbierta = devolucion ? await bloquearCaja(conn, devolucion.sesion_caja_id, session.sub) : false;

    const [ventaRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, folio, tipo_venta, estado, total FROM ventas WHERE id = ? FOR UPDATE`,
      [ventaId]
    );
    const venta = ventaRows[0];
    if (!venta) { await conn.rollback(); return { error: 'La nota no existe.' }; }
    if (venta.tipo_venta !== 'credito') {
      await conn.rollback();
      return { error: 'Por ahora solo se pueden cancelar apartados (ventas a crédito).' };
    }
    if (venta.estado === 'cancelada') { await conn.rollback(); return { error: 'Esta nota ya está cancelada.' }; }

    const [abRows] = await conn.query<RowDataPacket[]>(
      `SELECT COALESCE(SUM(monto), 0) AS abonado FROM abonos WHERE venta_id = ?`,
      [ventaId]
    );
    const abonado = Number(abRows[0]?.abonado ?? 0);
    if (centavos(abonado) >= centavos(venta.total)) {
      await conn.rollback();
      return { error: 'Esta nota ya está liquidada. Si salió mal, usa "Cambiar productos".' };
    }

    if (devolucion) {
      if (centavos(devolucion.monto) > centavos(abonado)) {
        await conn.rollback();
        return { error: `No se puede devolver más de lo que abonó la clienta (${pesos(abonado)}).` };
      }
      if (!cajaAbierta) {
        await conn.rollback();
        return { error: 'Abre tu caja para registrar la devolución.' };
      }
      const monto = centavos(devolucion.monto) / 100;
      await conn.query(
        `INSERT INTO abonos (venta_id, tipo, monto, metodo_pago, usuario_id, sesion_caja_id)
         VALUES (?, 'devolucion', ?, ?, ?, ?)`,
        [ventaId, -monto, devolucion.metodo_pago, session.sub, devolucion.sesion_caja_id]
      );
      if (devolucion.metodo_pago === 'efectivo') {
        await conn.query(
          `UPDATE sesiones_caja SET saldo_final_esperado = saldo_final_esperado - ? WHERE id = ?`,
          [monto, devolucion.sesion_caja_id]
        );
      }
    }

    const piezas = await devolverPiezasDeNota(
      conn, { id: Number(venta.id), folio: String(venta.folio) }, session.sub, `Nota cancelada: ${motivoLimpio}`);
    await conn.query(
      `UPDATE ventas SET estado = 'cancelada', cancelada_at = NOW(), cancelada_por = ?, motivo_cancelacion = ?
       WHERE id = ?`,
      [session.sub, motivoLimpio, ventaId]
    );

    await conn.commit();
    revalidatePath('/ventas');
    revalidatePath(`/ventas/${ventaId}`);
    revalidatePath('/dashboard');
    revalidatePath('/cuentas-por-cobrar');
    revalidatePath('/productos');
    revalidatePath('/inventario');
    revalidatePath('/caja');
    return { success: true, piezas, abonado, devuelto: devolucion ? centavos(devolucion.monto) / 100 : 0 };
  } catch (e) {
    await conn.rollback();
    console.error(e);
    return { error: 'Error al cancelar la nota.' };
  } finally {
    conn.release();
  }
}

// ─── Cambiar productos de un apartado: datos para precargar el wizard ─────────
export interface NotaParaSustituir {
  id: number;
  folio: string;
  total: number;
  abonado: number;
  cliente: Cliente | null;
  descuento_porcentaje: number | null;
  /** Productos de la nota, con el stock que tendrán al regresar las piezas de esta nota. */
  lineas: { producto: Producto; cantidad: number }[];
  /** Productos que llevaban el 20% de la promoción. */
  productosConDescuento: number[];
  /** Piezas que esta nota tiene apartadas, por producto (se suman al stock disponible). */
  apartadas: Record<number, number>;
}

export async function getNotaParaSustituir(ventaId: number): Promise<NotaParaSustituir | { error: string }> {
  const session = await getSession();
  if (!tienePermiso(session, 'ventas', 'editar')) {
    return { error: 'No tienes permiso para cambiar notas (Ventas › Editar).' };
  }
  const [vRows] = await pool.query<RowDataPacket[]>(`
    SELECT v.id, v.folio, v.total, v.tipo_venta, v.estado, v.cliente_id, v.descuento_porcentaje,
           COALESCE((SELECT SUM(a.monto) FROM abonos a WHERE a.venta_id = v.id), 0) AS abonado
    FROM ventas v WHERE v.id = ?
  `, [ventaId]);
  const v = vRows[0];
  if (!v) return { error: 'La nota no existe.' };
  if (v.tipo_venta !== 'credito') return { error: 'Solo se pueden cambiar apartados (ventas a crédito).' };
  if (v.estado !== 'activa') return { error: 'Esta nota ya está cancelada.' };

  const [detRows] = await pool.query<RowDataPacket[]>(`
    SELECT producto_id, SUM(cantidad) AS cantidad, SUM(descuento_aplicado) AS descuento
    FROM detalles_ventas WHERE venta_id = ? GROUP BY producto_id ORDER BY MIN(id)
  `, [ventaId]);
  const ids = detRows.map(d => Number(d.producto_id));
  const [prodRows] = ids.length
    ? await pool.query<RowDataPacket[]>(`
        SELECT p.*, m.nombre AS marca_nombre FROM productos p
        LEFT JOIN marcas m ON m.id = p.marca_id WHERE p.id IN (?)`, [ids])
    : [[] as RowDataPacket[]];
  const productos = new Map(prodRows.map(r => [Number(r.id), r as Producto]));

  const apartadas: Record<number, number> = {};
  const lineas: NotaParaSustituir['lineas'] = [];
  for (const d of detRows) {
    const p = productos.get(Number(d.producto_id));
    if (!p) continue;
    const cantidad = Number(d.cantidad);
    apartadas[p.id] = cantidad;
    lineas.push({
      producto: { ...p, precio: Number(p.precio), precio_descuento: p.precio_descuento == null ? null : Number(p.precio_descuento),
        stock: Number(p.stock ?? 0) + cantidad },
      cantidad,
    });
  }

  let cliente: Cliente | null = null;
  if (v.cliente_id) {
    const [cRows] = await pool.query<RowDataPacket[]>('SELECT * FROM clientes WHERE id = ?', [v.cliente_id]);
    cliente = (cRows[0] as Cliente) ?? null;
  }

  return {
    id: Number(v.id), folio: String(v.folio), total: Number(v.total), abonado: Number(v.abonado),
    cliente, descuento_porcentaje: v.descuento_porcentaje == null ? null : Number(v.descuento_porcentaje),
    lineas,
    productosConDescuento: detRows.filter(d => Number(d.descuento) > 0).map(d => Number(d.producto_id)),
    apartadas,
  };
}

export async function getVentas(filtro?: { desde?: string; hasta?: string }): Promise<Venta[]> {
  const session = await getSession();
  if (!tienePermiso(session, 'ventas', 'ver')) return [];

  // FIX: sin interpolación — condiciones como parámetros, estructura fija
  const conditions: string[] = [];
  const params: string[] = [];

  if (filtro?.desde) { conditions.push('DATE(v.creado_at) >= ?'); params.push(filtro.desde); }
  if (filtro?.hasta) { conditions.push('DATE(v.creado_at) <= ?'); params.push(filtro.hasta); }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [rows] = await pool.query<RowDataPacket[]>(`
    SELECT v.*, c.nombre AS cliente_nombre, u.nombre AS usuario_nombre,
           v.total - COALESCE((SELECT SUM(a.monto) FROM abonos a WHERE a.venta_id = v.id), 0) AS saldo_pendiente,
           -- Lo abonado el día del último abono (hora de México, ver getDashboardStats): es el
           -- monto que la lista muestra junto a la fecha de ese último abono.
           (SELECT COALESCE(SUM(a2.monto), 0) FROM abonos a2
             WHERE a2.venta_id = v.id
               AND DATE(a2.creado_at - INTERVAL 6 HOUR) =
                   (SELECT DATE(MAX(a3.creado_at) - INTERVAL 6 HOUR) FROM abonos a3 WHERE a3.venta_id = v.id)
           ) AS abonado_ultimo_dia
    FROM ventas v
    LEFT JOIN clientes c ON c.id = v.cliente_id
    JOIN usuarios u ON u.id = v.usuario_id
    ${where}
    ORDER BY v.creado_at DESC
    LIMIT 500
  `, params);
  return rows as Venta[];
}

// ─── Abonos cobrados (lista de Ventas) ────────────────────────────────────────
// Un abono se muestra en el día en que se cobró, no en el de la venta original.
export interface AbonoListado {
  id: number;
  venta_id: number;
  folio: string;
  cliente_nombre: string | null;
  monto: number;
  metodo_pago: 'efectivo' | 'transferencia' | 'tarjeta';
  usuario_nombre: string | null;   // quién lo cobró
  creado_at: string;
  venta_creado_at: string;
  /** Este abono dejó el saldo de la venta en 0. */
  liquidacion: boolean;
  /** La nota se canceló (apartado vencido). */
  venta_cancelada: boolean;
  /** 'devolucion' = dinero regresado a la clienta al cancelar (monto negativo). */
  tipo: 'abono' | 'devolucion';
}

export async function getAbonosRecientes(): Promise<AbonoListado[]> {
  const session = await getSession();
  if (!tienePermiso(session, 'ventas', 'ver')) return [];

  // `liquidacion`: el acumulado de abonos de la venta hasta este abono ya cubre el total.
  const [rows] = await pool.query<RowDataPacket[]>(`
    SELECT
      a.id, a.venta_id, a.tipo, v.folio, c.nombre AS cliente_nombre,
      a.monto, a.metodo_pago, u.nombre AS usuario_nombre,
      a.creado_at, v.creado_at AS venta_creado_at, v.estado = 'cancelada' AS venta_cancelada,
      a.tipo = 'abono' AND SUM(a.monto) OVER (PARTITION BY a.venta_id ORDER BY a.creado_at, a.id) >= v.total AS liquidacion
    FROM abonos a
    JOIN ventas v        ON v.id = a.venta_id
    LEFT JOIN clientes c ON c.id = v.cliente_id
    LEFT JOIN usuarios u ON u.id = a.usuario_id
    ORDER BY a.creado_at DESC, a.id DESC
    LIMIT 500
  `);
  return rows.map(r => ({
    ...r, monto: Number(r.monto),
    liquidacion: Boolean(Number(r.liquidacion)), venta_cancelada: Boolean(Number(r.venta_cancelada)),
  })) as AbonoListado[];
}

export async function getDashboardStats() {
  const session = await getSession();
  if (!session || session.rol !== 'admin') return null;

  // FIX: CURDATE() se evalúa en la zona horaria del servidor de MySQL (UTC en
  // Hostinger), que ya lleva ~6h de adelanto sobre America/Mexico_City. Cada
  // tarde, entre las 18:00 y medianoche hora de México, CURDATE() ya marcaba el
  // día siguiente y estas consultas dejaban de contar las ventas del día en
  // curso. Se compara contra el día calculado en la zona horaria de la app, y
  // `creado_at` (guardado en UTC) se recorre -6h antes de extraer la fecha para
  // que coincida con el día calendario en México.
  const hoy        = todayLocal();
  const inicioMes  = monthStartLocal();

  // Las notas canceladas no cuentan como ventas; sus abonos sí cuentan como
  // ingreso (ese dinero se cobró: en un apartado vencido la tienda se queda el anticipo).
  //
  // "Ingresos" = dinero realmente cobrado: una venta de contado cuenta
  // completa el día en que se hace; una venta a crédito solo cuenta lo que
  // se ha abonado (en la fecha del abono, no en la de la venta original).
  const [ventasHoy] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total_ventas,
            COALESCE(SUM(CASE WHEN tipo_venta = 'contado' THEN total ELSE 0 END), 0) AS ingresos_contado
     FROM ventas WHERE estado = 'activa' AND DATE(creado_at - INTERVAL 6 HOUR) = ?`,
    [hoy]
  );
  const [abonosHoy] = await pool.query<RowDataPacket[]>(
    `SELECT COALESCE(SUM(monto), 0) AS monto FROM abonos WHERE DATE(creado_at - INTERVAL 6 HOUR) = ?`,
    [hoy]
  );
  const [ventasMes] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total_ventas,
            COALESCE(SUM(CASE WHEN tipo_venta = 'contado' THEN total ELSE 0 END), 0) AS ingresos_contado
     FROM ventas WHERE estado = 'activa' AND DATE(creado_at - INTERVAL 6 HOUR) >= ?`,
    [inicioMes]
  );
  const [abonosMes] = await pool.query<RowDataPacket[]>(
    `SELECT COALESCE(SUM(monto), 0) AS monto FROM abonos WHERE DATE(creado_at - INTERVAL 6 HOUR) >= ?`,
    [inicioMes]
  );
  const [totalStock] = await pool.query<RowDataPacket[]>(
    `SELECT COALESCE(SUM(stock), 0) AS stock_total FROM productos`
  );

  return {
    hoy: {
      total_ventas: Number(ventasHoy[0]?.total_ventas ?? 0),
      ingresos:     Number(ventasHoy[0]?.ingresos_contado ?? 0) + Number(abonosHoy[0]?.monto ?? 0),
    },
    mes: {
      total_ventas: Number(ventasMes[0]?.total_ventas ?? 0),
      ingresos:     Number(ventasMes[0]?.ingresos_contado ?? 0) + Number(abonosMes[0]?.monto ?? 0),
    },
    stock_total: Number(totalStock[0]?.stock_total ?? 0),
  };
}

// ─── Dashboard por rango ──────────────────────────────────────────────────────
export interface DashboardRangeData {
  ventas_por_dia: { fecha: string; ventas: number; ingresos: number }[];
  total_ventas: number;
  total_ingresos: number;
  ticket_promedio: number;
  productos_vendidos: number;
}

export async function getDashboardByRange(
  desde: string,
  hasta: string,
): Promise<DashboardRangeData | null> {
  const session = await getSession();
  if (!session || session.rol !== 'admin') return null;
  // Validar que sean fechas YYYY-MM-DD válidas para evitar inyección
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (!dateRegex.test(desde) || !dateRegex.test(hasta)) return null;

  // FIX: creado_at se guarda en UTC; se recorre -6h antes de extraer la fecha
  // para comparar contra el día calendario de America/Mexico_City (ver nota en
  // getDashboardStats).
  //
  // "Ingresos" = dinero realmente cobrado, no valor vendido: una venta de
  // contado cuenta completa el día en que se hizo; una venta a crédito solo
  // cuenta lo que se ha abonado, en la fecha de cada abono (que puede caer
  // en un día distinto al de la venta original) — por eso se combinan dos
  // consultas por fecha en vez de una sola sobre `ventas`.
  const [ventasPorDiaContado] = await pool.query<RowDataPacket[]>(
    `SELECT
       DATE_FORMAT(DATE(creado_at - INTERVAL 6 HOUR), '%Y-%m-%d') AS fecha,
       COUNT(*)                                                                    AS ventas,
       COALESCE(SUM(CASE WHEN tipo_venta = 'contado' THEN total ELSE 0 END), 0)    AS ingresos
     FROM ventas
     WHERE estado = 'activa' AND DATE(creado_at - INTERVAL 6 HOUR) BETWEEN ? AND ?
     GROUP BY fecha`,
    [desde, hasta]
  );
  const [abonosPorDia] = await pool.query<RowDataPacket[]>(
    `SELECT DATE_FORMAT(DATE(creado_at - INTERVAL 6 HOUR), '%Y-%m-%d') AS fecha,
            COALESCE(SUM(monto), 0) AS monto
     FROM abonos
     WHERE DATE(creado_at - INTERVAL 6 HOUR) BETWEEN ? AND ?
     GROUP BY fecha`,
    [desde, hasta]
  );

  // Un día puede tener abonos sin ninguna venta nueva ese día — se combinan
  // por fecha en vez de asumir que ambas consultas cubren los mismos días.
  const porDia = new Map<string, { fecha: string; ventas: number; ingresos: number }>();
  for (const row of ventasPorDiaContado) {
    porDia.set(row.fecha, { fecha: row.fecha, ventas: Number(row.ventas), ingresos: Number(row.ingresos) });
  }
  for (const row of abonosPorDia) {
    const existente = porDia.get(row.fecha);
    if (existente) existente.ingresos += Number(row.monto);
    else porDia.set(row.fecha, { fecha: row.fecha, ventas: 0, ingresos: Number(row.monto) });
  }
  const ventasPorDia = Array.from(porDia.values()).sort((a, b) => a.fecha.localeCompare(b.fecha));

  const [resumen] = await pool.query<RowDataPacket[]>(
    `SELECT
       COUNT(*)                                        AS total_ventas,
       COALESCE(AVG(total), 0)                         AS ticket_promedio,
       COALESCE(SUM(dv.cantidad_total), 0)             AS productos_vendidos
     FROM ventas v
     LEFT JOIN (
       SELECT venta_id, SUM(cantidad) AS cantidad_total
       FROM detalles_ventas GROUP BY venta_id
     ) dv ON dv.venta_id = v.id
     WHERE v.estado = 'activa' AND DATE(v.creado_at - INTERVAL 6 HOUR) BETWEEN ? AND ?`,
    [desde, hasta]
  );

  const r = resumen[0] ?? {};
  return {
    ventas_por_dia:     ventasPorDia,
    total_ventas:       Number(r.total_ventas ?? 0),
    total_ingresos:     parseFloat(ventasPorDia.reduce((s, d) => s + d.ingresos, 0).toFixed(2)),
    ticket_promedio:    Number(r.ticket_promedio ?? 0),
    productos_vendidos: Number(r.productos_vendidos ?? 0),
  };
}

// ─── Cuentas por cobrar ───────────────────────────────────────────────────────
export interface CuentaPorCobrar {
  venta_id: number;
  folio: string;
  cliente_id: number;
  cliente_nombre: string;
  usuario_nombre: string;
  total: number;
  abonado: number;
  saldo_pendiente: number;
  creado_at: string;
  /** Fecha del abono más reciente; null si nunca ha abonado. */
  ultimo_abono: string | null;
  /** Días desde el último abono (o desde la venta, si no hay abonos). */
  dias_sin_abonar: number;
}

export async function getCuentasPorCobrar(): Promise<CuentaPorCobrar[]> {
  const session = await getSession();
  if (!tienePermiso(session, 'ventas', 'ver')) return [];

  const [rows] = await pool.query<RowDataPacket[]>(`
    SELECT
      v.id AS venta_id, v.folio, v.cliente_id, c.nombre AS cliente_nombre,
      u.nombre AS usuario_nombre, v.total, v.creado_at,
      COALESCE(SUM(a.monto), 0)              AS abonado,
      v.total - COALESCE(SUM(a.monto), 0)    AS saldo_pendiente,
      MAX(a.creado_at)                       AS ultimo_abono,
      -- -6h en ambos lados: días calendario de America/Mexico_City (ver getDashboardStats).
      DATEDIFF(NOW() - INTERVAL 6 HOUR, COALESCE(MAX(a.creado_at), v.creado_at) - INTERVAL 6 HOUR) AS dias_sin_abonar
    FROM ventas v
    JOIN clientes c      ON c.id = v.cliente_id
    JOIN usuarios u      ON u.id = v.usuario_id
    LEFT JOIN abonos a   ON a.venta_id = v.id
    WHERE v.tipo_venta = 'credito' AND v.estado = 'activa'
    GROUP BY v.id
    HAVING saldo_pendiente > 0
    ORDER BY v.creado_at ASC
  `);
  return rows.map(r => ({ ...r, dias_sin_abonar: Number(r.dias_sin_abonar) })) as CuentaPorCobrar[];
}

// ─── Export de ventas a Excel (/dashboard/exportar) ───────────────────────────
export interface VentaExportRow {
  folio: string;
  fecha: string;            // 'YYYY-MM-DD HH:MM:SS', hora de México
  cliente_nombre: string | null;
  usuario_id: number;
  usuario_nombre: string;
  tipo_venta: 'contado' | 'credito';
  metodo_pago: string | null;
  subtotal: number;         // antes de cualquier descuento
  descuento: number;        // promoción + descuento adicional
  total: number;
  saldo_pendiente: number;
}

export interface DetalleVentaExportRow {
  folio: string;
  fecha: string;
  producto_id: number;
  producto_nombre: string;
  producto_sku: string;
  categoria_nombre: string | null;
  marca_nombre: string | null;
  cantidad: number;
  precio_unitario: number;
  descuento: number;        // promoción de la línea
  importe: number;          // subtotal de la línea, antes del descuento adicional de la venta
}

export interface AbonoExportRow {
  /** 'devolucion' = dinero regresado a la clienta al cancelar la nota (monto negativo). */
  tipo: 'abono' | 'devolucion';
  fecha: string;            // fecha del abono, hora de México
  folio: string;
  fecha_venta: string;
  cliente_nombre: string | null;
  monto: number;
  metodo_pago: string;
  usuario_nombre: string;   // quién cobró
}

export interface VentasExportData {
  ventas: VentaExportRow[];
  detalles: DetalleVentaExportRow[];
  abonos: AbonoExportRow[];
  /** Nombres de los vendedores filtrados, para el subtítulo del reporte. */
  vendedoresNombres: string[];
}

export interface VentasExportPreview {
  ventas: number;
  piezas: number;
  vendido: number;
  cobrado: number;
  saldo: number;
  abonos: number;
}

export async function getVentasParaExport(opciones: ExportVentasOpciones): Promise<VentasExportData | null> {
  const session = await getSession();
  if (!session || session.rol !== 'admin') return null;
  const o = validarOpciones(opciones);
  if (!o) return null;

  // creado_at está en UTC; -6h para el día/hora de America/Mexico_City (ver getDashboardStats).
  // Filtros de ventas: periodo, tipo, vendedor (quien hizo la venta) y método de
  // pago — en contado es el de la venta; en crédito, que tenga algún abono con ese método.
  // Las notas canceladas no son ventas (sus piezas regresaron al inventario); sus abonos
  // sí salen en la hoja de abonos porque ese dinero se cobró.
  const condV: string[] = ["v.estado = 'activa'", 'DATE(v.creado_at - INTERVAL 6 HOUR) BETWEEN ? AND ?'];
  const paramsV: unknown[] = [o.desde, o.hasta];
  if (o.tipo !== 'todos')  { condV.push('v.tipo_venta = ?'); paramsV.push(o.tipo); }
  if (o.vendedores.length) { condV.push('v.usuario_id IN (?)'); paramsV.push(o.vendedores); }
  if (o.metodos.length) {
    condV.push(`((v.tipo_venta = 'contado' AND v.metodo_pago IN (?))
      OR (v.tipo_venta = 'credito' AND EXISTS (
        SELECT 1 FROM abonos ab WHERE ab.venta_id = v.id AND ab.metodo_pago IN (?))))`);
    paramsV.push(o.metodos, o.metodos);
  }
  const whereV = condV.join(' AND ');

  // Filtros de abonos: fecha del abono, método del abono y quién lo cobró.
  // Los abonos solo existen en ventas a crédito.
  const condA: string[] = ['DATE(a.creado_at - INTERVAL 6 HOUR) BETWEEN ? AND ?'];
  const paramsA: unknown[] = [o.desde, o.hasta];
  if (o.vendedores.length) { condA.push('a.usuario_id IN (?)'); paramsA.push(o.vendedores); }
  if (o.metodos.length)    { condA.push('a.metodo_pago IN (?)'); paramsA.push(o.metodos); }

  const [ventas] = await pool.query<RowDataPacket[]>(`
    SELECT
      v.folio,
      DATE_FORMAT(v.creado_at - INTERVAL 6 HOUR, '%Y-%m-%d %H:%i:%s') AS fecha,
      c.nombre AS cliente_nombre,
      v.usuario_id,
      u.nombre AS usuario_nombre,
      v.tipo_venta, v.metodo_pago, v.total,
      COALESCE(d.bruto, 0)                     AS subtotal,
      COALESCE(d.promo, 0) + v.descuento_monto AS descuento,
      -- Contado se cobra completo al momento; solo crédito puede tener saldo.
      CASE WHEN v.tipo_venta = 'credito' THEN v.total - COALESCE(a.abonado, 0) ELSE 0 END AS saldo_pendiente
    FROM ventas v
    LEFT JOIN clientes c ON c.id = v.cliente_id
    LEFT JOIN usuarios u ON u.id = v.usuario_id
    LEFT JOIN (
      SELECT venta_id, SUM(cantidad * precio_unitario) AS bruto, SUM(descuento_aplicado) AS promo
      FROM detalles_ventas GROUP BY venta_id
    ) d ON d.venta_id = v.id
    LEFT JOIN (
      SELECT venta_id, SUM(monto) AS abonado FROM abonos GROUP BY venta_id
    ) a ON a.venta_id = v.id
    WHERE ${whereV}
    ORDER BY v.creado_at ASC
  `, paramsV);

  const [detalles] = await pool.query<RowDataPacket[]>(`
    SELECT
      v.folio,
      DATE_FORMAT(v.creado_at - INTERVAL 6 HOUR, '%Y-%m-%d %H:%i:%s') AS fecha,
      dv.producto_id,
      COALESCE(p.nombre, '[Producto eliminado]') AS producto_nombre,
      COALESCE(p.sku, '—')                       AS producto_sku,
      cat.nombre AS categoria_nombre,
      m.nombre   AS marca_nombre,
      dv.cantidad, dv.precio_unitario,
      dv.descuento_aplicado AS descuento,
      dv.subtotal           AS importe
    FROM detalles_ventas dv
    JOIN ventas v            ON v.id   = dv.venta_id
    LEFT JOIN productos p    ON p.id   = dv.producto_id
    LEFT JOIN categorias cat ON cat.id = p.categoria_id
    LEFT JOIN marcas m       ON m.id   = p.marca_id
    WHERE ${whereV}
    ORDER BY v.creado_at ASC, dv.id ASC
  `, paramsV);

  let abonos: RowDataPacket[] = [];
  if (o.tipo !== 'contado') {
    [abonos] = await pool.query<RowDataPacket[]>(`
      SELECT
        a.tipo,
        DATE_FORMAT(a.creado_at - INTERVAL 6 HOUR, '%Y-%m-%d %H:%i:%s') AS fecha,
        v.folio,
        DATE_FORMAT(v.creado_at - INTERVAL 6 HOUR, '%Y-%m-%d %H:%i:%s') AS fecha_venta,
        c.nombre AS cliente_nombre,
        a.monto, a.metodo_pago,
        u.nombre AS usuario_nombre
      FROM abonos a
      JOIN ventas v        ON v.id = a.venta_id
      LEFT JOIN clientes c ON c.id = v.cliente_id
      LEFT JOIN usuarios u ON u.id = a.usuario_id
      WHERE ${condA.join(' AND ')}
      ORDER BY a.creado_at ASC
    `, paramsA);
  }

  let vendedoresNombres: string[] = [];
  if (o.vendedores.length) {
    const [rows] = await pool.query<RowDataPacket[]>(
      'SELECT nombre FROM usuarios WHERE id IN (?) ORDER BY nombre ASC', [o.vendedores]);
    vendedoresNombres = rows.map(r => r.nombre);
  }

  return {
    ventas: ventas.map(r => ({
      folio: r.folio, fecha: r.fecha, cliente_nombre: r.cliente_nombre,
      usuario_id: Number(r.usuario_id), usuario_nombre: r.usuario_nombre ?? '—',
      tipo_venta: r.tipo_venta, metodo_pago: r.metodo_pago,
      subtotal: Number(r.subtotal), descuento: Number(r.descuento), total: Number(r.total),
      saldo_pendiente: Math.max(0, Number(r.saldo_pendiente)),
    })),
    detalles: detalles.map(r => ({
      folio: r.folio, fecha: r.fecha, producto_id: Number(r.producto_id),
      producto_nombre: r.producto_nombre, producto_sku: r.producto_sku,
      categoria_nombre: r.categoria_nombre, marca_nombre: r.marca_nombre, cantidad: Number(r.cantidad),
      precio_unitario: Number(r.precio_unitario), descuento: Number(r.descuento), importe: Number(r.importe),
    })),
    abonos: abonos.map(r => ({
      tipo: r.tipo, fecha: r.fecha, folio: r.folio, fecha_venta: r.fecha_venta, cliente_nombre: r.cliente_nombre,
      monto: Number(r.monto), metodo_pago: r.metodo_pago, usuario_nombre: r.usuario_nombre ?? '—',
    })),
    vendedoresNombres,
  };
}

export async function getVentasExportPreview(opciones: ExportVentasOpciones): Promise<VentasExportPreview | null> {
  const data = await getVentasParaExport(opciones);
  if (!data) return null;
  const r2 = (n: number) => parseFloat(n.toFixed(2));
  // "Cobrado" = ventas de contado + abonos del periodo (mismo criterio que "Ingresos" del Dashboard).
  const cobrado = data.ventas.filter(v => v.tipo_venta === 'contado').reduce((s, v) => s + v.total, 0)
    + data.abonos.reduce((s, a) => s + a.monto, 0);
  return {
    ventas:  data.ventas.length,
    piezas:  data.detalles.reduce((s, d) => s + d.cantidad, 0),
    vendido: r2(data.ventas.reduce((s, v) => s + v.total, 0)),
    cobrado: r2(cobrado),
    saldo:   r2(data.ventas.reduce((s, v) => s + v.saldo_pendiente, 0)),
    abonos:  data.abonos.length,
  };
}
