// Reglas de la lista de Ventas (Historial de ventas): qué fecha y qué monto se
// muestran por fila y en qué orden. Funciones puras, sin React, para poder
// probarlas por separado.
import { parseMySQL } from '@/lib/utils';
import type { Venta } from '@/types';

export type EstadoPago = 'pagada' | 'parcial' | 'pendiente' | 'cancelada';

export function estadoPago(v: Venta): EstadoPago {
  if (v.estado === 'cancelada') return 'cancelada';
  if (v.tipo_venta !== 'credito') return 'pagada';
  const saldo = Number(v.saldo_pendiente ?? 0);
  if (saldo <= 0) return 'pagada';
  if (saldo >= Number(v.total)) return 'pendiente';
  return 'parcial';
}

/** Fecha de la fila: apartado con abonos = su último abono; si no, la de la venta. */
export function fechaFila(v: Venta): string {
  return v.tipo_venta === 'credito' && v.ultimo_abono ? v.ultimo_abono : v.creado_at;
}

/**
 * Monto que acompaña a la fecha de la fila: contado = total de la venta; apartado con
 * abonos = lo abonado el día de su último abono (misma fecha que muestra la fila).
 */
export function montoFila(v: Venta): number {
  if (v.tipo_venta !== 'credito') return Number(v.total);
  if (v.ultimo_abono) return Number(v.abonado_ultimo_dia ?? 0);
  // Sin la columna ultimo_abono (BD sin la migración 007): todo lo abonado.
  return Math.max(0, Number(v.total) - Number(v.saldo_pendiente ?? v.total));
}

/** Momento más reciente en que pasó algo con la venta (se hizo o recibió un abono). Ordena la lista. */
export function ultimaActividad(v: Venta): number {
  const venta = parseMySQL(v.creado_at).getTime();
  const abono = v.ultimo_abono ? parseMySQL(v.ultimo_abono).getTime() : 0;
  return Math.max(venta, abono);
}

// ─── Abonos ───────────────────────────────────────────────────────────────────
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

// ─── Lo que entró en un día ───────────────────────────────────────────────────
export interface MovimientoDia {
  key: string;
  hora: string;
  concepto: string;
  ventaId: number;
  folio: string;
  cliente: string | null;
  metodo: string | null;
  importe: number;
}

/**
 * Ventas y abonos de un mismo día en una sola lista, en orden de hora (ver TablaDia). Recibe TODAS las
 * ventas hechas y TODOS los abonos cobrados ese día; aplica búsqueda y método de pago.
 */
export function movimientosDelDia(
  ventasDia: Venta[], abonosDia: AbonoListado[], filtro: { busqueda: string; metodos: readonly string[] },
): MovimientoDia[] {
  const q = filtro.busqueda.trim().toLowerCase();
  const coincide = (folio: string, cliente: string | null, persona: string | null, metodo: string | null) =>
    (folio.toLowerCase().includes(q) ||
      (cliente ?? '').toLowerCase().includes(q) ||
      (persona ?? '').toLowerCase().includes(q)) &&
    (filtro.metodos.length === 0 || (metodo != null && filtro.metodos.includes(metodo)));

  const apartadosDelDia = new Set(ventasDia.filter(v => v.tipo_venta === 'credito').map(v => v.id));
  const conAnticipo = new Set(abonosDia.filter(a => a.tipo !== 'devolucion').map(a => a.venta_id));
  const filas: MovimientoDia[] = [];

  for (const v of ventasDia) {
    if (v.tipo_venta !== 'credito') {
      if (!coincide(v.folio, v.cliente_nombre ?? null, v.usuario_nombre ?? null, v.metodo_pago ?? null)) continue;
      filas.push({ key: `v${v.id}`, hora: v.creado_at, concepto: 'Venta', ventaId: v.id, folio: v.folio,
        cliente: v.cliente_nombre ?? null, metodo: v.metodo_pago ?? null, importe: Number(v.total) });
    } else if (!conAnticipo.has(v.id)) {
      // Apartado sin anticipo ese día: se muestra para que se vea, pero no suma.
      if (!coincide(v.folio, v.cliente_nombre ?? null, v.usuario_nombre ?? null, null)) continue;
      const concepto = v.estado === 'cancelada' ? 'Apartado (cancelado)'
        : v.sustituye_a ? 'Cambio de productos' : 'Apartado (sin anticipo)';
      filas.push({ key: `v${v.id}`, hora: v.creado_at, concepto, ventaId: v.id,
        folio: v.folio, cliente: v.cliente_nombre ?? null, metodo: null, importe: 0 });
    }
  }

  // El primer abono de un apartado hecho ese mismo día es su anticipo.
  const vistos = new Set<number>();
  const abonosOrdenados = [...abonosDia].sort((x, y) => parseMySQL(x.creado_at).getTime() - parseMySQL(y.creado_at).getTime());
  for (const a of abonosOrdenados) {
    const devolucion = a.tipo === 'devolucion';
    const esAnticipo = !devolucion && apartadosDelDia.has(a.venta_id) && !vistos.has(a.venta_id);
    if (!devolucion) vistos.add(a.venta_id);
    if (!coincide(a.folio, a.cliente_nombre, a.usuario_nombre, a.metodo_pago)) continue;
    // Devolución al cancelar: importe negativo, resta del total del día (como en el corte).
    const concepto = devolucion ? 'Devolución a la clienta'
      : esAnticipo
        ? (a.liquidacion ? 'Apartado (liquidado)' : 'Apartado (anticipo)')
        : (a.liquidacion ? 'Liquidación' : 'Abono');
    filas.push({ key: `a${a.id}`, hora: a.creado_at, concepto, ventaId: a.venta_id, folio: a.folio,
      cliente: a.cliente_nombre, metodo: a.metodo_pago, importe: a.monto });
  }

  return filas.sort((x, y) => parseMySQL(x.hora).getTime() - parseMySQL(y.hora).getTime());
}
