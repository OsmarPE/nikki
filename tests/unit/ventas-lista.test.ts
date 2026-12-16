import { describe, expect, it } from 'vitest';
import { estadoPago, fechaFila, montoFila, movimientosDelDia, type AbonoListado } from '@/lib/ventas-lista';
import type { Venta } from '@/types';

const venta = (id: number, x: Partial<Venta> = {}) => ({
  id, folio: `VTA-${id}`, tipo_venta: 'contado', estado: 'activa', total: 100, metodo_pago: 'efectivo',
  cliente_nombre: null, usuario_nombre: 'Vendedor', creado_at: `2026-12-16 18:0${id}:00`, ...x,
}) as Venta;
const abono = (id: number, venta_id: number, x: Partial<AbonoListado> = {}) => ({
  id, venta_id, folio: `VTA-${venta_id}`, tipo: 'abono', monto: 50, metodo_pago: 'efectivo', cliente_nombre: 'Ana',
  usuario_nombre: 'Vendedor', creado_at: `2026-12-16 19:0${id}:00`, venta_creado_at: '', liquidacion: false, venta_cancelada: false, ...x,
}) as AbonoListado;
const todo = { busqueda: '', metodos: [] };

describe('estado y monto de la fila', () => {
  const credito = (saldo_pendiente: number, x: Partial<Venta> = {}) => venta(1, { tipo_venta: 'credito', saldo_pendiente, ...x });
  it('estado de pago', () => {
    expect(estadoPago(venta(1))).toBe('pagada');
    expect([credito(100), credito(40), credito(0)].map(estadoPago)).toEqual(['pendiente', 'parcial', 'pagada']);
    expect(estadoPago(credito(0, { estado: 'cancelada' }))).toBe('cancelada');
  });
  it('un apartado muestra la fecha y lo abonado de su último abono', () => {
    const v = credito(40, { ultimo_abono: '2026-12-20 18:00:00', abonado_ultimo_dia: 25 });
    expect([fechaFila(v), montoFila(v)]).toEqual(['2026-12-20 18:00:00', 25]);
  });
});

describe('lo que entró en un día', () => {
  it('junta ventas, anticipos, abonos, liquidaciones y devoluciones, en orden', () => {
    const r = movimientosDelDia(
      [venta(1), venta(2, { tipo_venta: 'credito' }), venta(3, { tipo_venta: 'credito' })],
      [abono(1, 2), abono(2, 2), abono(3, 9, { liquidacion: true }), abono(4, 8, { tipo: 'devolucion', monto: -30 })],
      todo,
    );
    expect(r.map(m => [m.concepto, m.importe])).toEqual([
      ['Venta', 100], ['Apartado (sin anticipo)', 0], ['Apartado (anticipo)', 50], ['Abono', 50],
      ['Liquidación', 50], ['Devolución a la clienta', -30],
    ]);
  });
  it('filtra por texto y método', () => {
    const ventas = [venta(1), venta(2, { metodo_pago: 'tarjeta' })];
    expect(movimientosDelDia(ventas, [abono(1, 9)], { busqueda: ' ANA ', metodos: [] })).toHaveLength(1);
    expect(movimientosDelDia(ventas, [abono(1, 9)], { busqueda: '', metodos: ['tarjeta'] }).map(m => m.ventaId)).toEqual([2]);
  });
});
