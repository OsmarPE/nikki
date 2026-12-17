import { beforeAll, describe, expect, it } from 'vitest';
import pool from '@/lib/db';
import { getCuentasPorCobrar } from '@/actions/ventas';
import { getMovimientosProducto, listarMovimientos } from '@/lib/inventario-consultas';
import { POR_PAGINA } from '@/lib/pagina';
import { contarVentas, getMovimientosDia, listarAbonos, listarVentas } from '@/lib/ventas-consultas';
import { ESTADOS, METODOS, leerFiltrosVentas, type ParametrosUrl } from '@/lib/ventas-filtros';
import { estadoPago, ultimaActividad } from '@/lib/ventas-lista';
import type { Venta } from '@/types';
import { crearCliente, crearPersona, crearProducto, cuantas, entrarComo, filas, insertar, vaciar, type Persona } from '../apoyo/datos';

// 1,300 ventas: las listas anteriores solo veían las últimas 500.
const VENTAS = 1300;
let vendedor: Persona, producto: number;
const f = (sp: ParametrosUrl = {}) => leerFiltrosVentas(sp);

/** Recorre todas las páginas. */
async function completa<T>(pedir: (p: string) => Promise<{ items: T[]; total: number }>): Promise<T[]> {
  const todo: T[] = [];
  for (let p = 1; ; p++) {
    const r = await pedir(String(p));
    todo.push(...r.items);
    if (todo.length >= r.total || r.items.length === 0) return todo;
  }
}

beforeAll(async () => {
  await vaciar();
  vendedor = await crearPersona('Vende', 'vendedor', { ventas: ['ver'], inventario: ['ver'] });
  await entrarComo(vendedor);
  const caja = await insertar('sesiones_caja', { usuario_id: vendedor.id, saldo_inicial: 0 });
  const ana = await crearCliente('Ana 100%_real'), bety = await crearCliente('Bety 100xx');
  producto = await crearProducto({ precio: 100, nombre: 'Crema 50%' });
  const otro = await crearProducto({ precio: 100, nombre: 'Crema 500' });

  const ventas: unknown[][] = [], abonos: unknown[][] = [], movs: unknown[][] = [];
  const base = Date.UTC(2026, 0, 1, 12);
  for (let i = 1; i <= VENTAS; i++) {
    const credito = i % 3 === 0;
    const cuando = new Date(base + i * 3_600_000);
    ventas.push([i, `VTA-${String(i).padStart(5, '0')}`, i % 2 ? ana : bety, vendedor.id, caja,
      credito ? 'credito' : 'contado', i % 21 === 0 ? 'cancelada' : 'activa', 100, credito ? null : METODOS[i % 2], cuando]);
    // i % 4: 0 sin abonos · 1 un abono parcial · 2 y 3 dos abonos que liquidan
    const n = credito ? [0, 1, 2, 2][i % 4] : 0;
    for (let k = 1; k <= n; k++) abonos.push([i, 50, METODOS[k], vendedor.id, caja, new Date(cuando.getTime() + k * 50 * 3_600_000)]);
    movs.push([i % 2 ? producto : otro, 'entrada', 'compra', 1, vendedor.id, cuando]);
  }
  await pool.query('INSERT INTO ventas (id, folio, cliente_id, usuario_id, sesion_caja_id, tipo_venta, estado, total, metodo_pago, creado_at) VALUES ?', [ventas]);
  await pool.query('INSERT INTO abonos (venta_id, monto, metodo_pago, usuario_id, sesion_caja_id, creado_at) VALUES ?', [abonos]);
  await pool.query('INSERT INTO movimientos_inventario (producto_id, tipo, motivo, cantidad, usuario_id, creado_at) VALUES ?', [movs]);
});

describe('lista de ventas', () => {
  it('recorre todas, sin repetir ni saltar, de la más reciente a la más vieja', async () => {
    const todas = await completa<Venta>(p => listarVentas(f({ p })));
    expect(new Set(todas.map(v => v.id)).size).toBe(VENTAS);
    const actividad = todas.map(ultimaActividad);
    expect(actividad).toEqual([...actividad].sort((a, b) => b - a));
  });

  it('cada filtro de estado y los números que muestra coinciden con la regla de la pantalla', async () => {
    const todas = await completa<Venta>(p => listarVentas(f({ p })));
    const conteos = await contarVentas();
    for (const estado of ESTADOS) {
      const esperadas = todas.filter(v => estadoPago(v) === estado).map(v => v.id);
      expect(esperadas.length).toBeGreaterThan(0);
      expect((await completa<Venta>(p => listarVentas(f({ p, estado })))).map(v => v.id)).toEqual(esperadas);
      expect(conteos.estados[estado]).toBe(esperadas.length);
    }
    for (const metodo of METODOS) {
      expect((await listarVentas(f({ metodo }))).total).toBe(conteos.metodos[metodo] ?? 0);
    }
  });

  it('encuentra la venta más vieja y busca % y _ como texto', async () => {
    expect((await listarVentas(f({ q: 'vta-00001' }))).items.map(v => v.id)).toEqual([1]);
    expect((await listarVentas(f({ q: '100%_' }))).total).toBe(VENTAS / 2);
    expect((await listarVentas(f({ q: "' OR 1=1 --" }))).total).toBe(0);
  });

  it('una página que ya no existe lleva a la última', async () => {
    const r = await listarVentas(f({ p: '9999' }));
    expect(r.pagina).toBe(Math.ceil(VENTAS / POR_PAGINA) - 1);
    expect(r.items.length).toBeGreaterThan(0);
  });
});

describe('abonos y día', () => {
  it('lista todos los abonos y marca solo el que liquida', async () => {
    const todos = await completa(p => listarAbonos(f({ p, vista: 'abonos' })));
    expect(todos).toHaveLength(await cuantas('abonos'));
    const liquidadas = (await filas('SELECT venta_id FROM abonos GROUP BY venta_id HAVING SUM(monto) >= 100')).length;
    expect(todos.filter(a => a.liquidacion)).toHaveLength(liquidadas);
  });

  it('un día suma lo cobrado de 00:00 a 23:59 en México', async () => {
    const [{ t }] = await filas(`
      SELECT (SELECT COALESCE(SUM(total), 0) FROM ventas WHERE tipo_venta = 'contado' AND DATE(creado_at - INTERVAL 6 HOUR) = '2026-01-20')
           + (SELECT COALESCE(SUM(monto), 0) FROM abonos WHERE DATE(creado_at - INTERVAL 6 HOUR) = '2026-01-20') AS t`);
    const dia = await getMovimientosDia(f({ fecha: '2026-01-20' }));
    expect(Number(t)).toBeGreaterThan(0);
    expect(dia.reduce((s, m) => s + m.importe, 0)).toBe(Number(t));
  });
});

it('cuentas por cobrar: lo último que se cobró va primero y solo salen las que deben', async () => {
  const cuentas = await getCuentasPorCobrar();
  expect(cuentas).toHaveLength((await listarVentas(f({ estado: 'parcial,pendiente' }))).total);
  expect(cuentas.some(c => !c.ultimo_abono) && cuentas.some(c => c.ultimo_abono)).toBe(true);
  const fechas = cuentas.map(c => new Date(c.ultimo_abono ?? c.creado_at).getTime());
  expect(fechas).toEqual([...fechas].sort((a, b) => b - a));
});

describe('movimientos de inventario', () => {
  it('cuenta y busca en todos; el producto trae su historial completo', async () => {
    expect((await listarMovimientos('', 0)).total).toBe(VENTAS);
    expect((await listarMovimientos('50%', 0)).total).toBe(VENTAS / 2);
    expect(await getMovimientosProducto(producto)).toHaveLength(VENTAS / 2);
  });
});

it('sin permiso para ver no devuelven nada', async () => {
  for (const quien of [null, await crearPersona('Nadie', 'vendedor', { clientes: ['ver'] })]) {
    await entrarComo(quien);
    expect((await listarVentas(f())).total).toBe(0);
    expect((await listarAbonos(f())).total).toBe(0);
    expect(await getMovimientosDia(f({ fecha: '2026-01-20' }))).toEqual([]);
    expect((await contarVentas()).estados).toEqual({});
    expect((await listarMovimientos('', 0)).total).toBe(0);
    expect(await getMovimientosProducto(producto)).toEqual([]);
  }
  await entrarComo(vendedor);
});
