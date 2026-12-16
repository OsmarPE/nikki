import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { abrirCaja, cerrarCaja, getResumenCajaHoy, getSesionesCaja } from '@/actions/caja';
import { cancelarVenta } from '@/actions/ventas';
import { getMovimientosDia } from '@/lib/ventas-consultas';
import { leerFiltrosVentas } from '@/lib/ventas-filtros';
import { todayLocal } from '@/lib/utils';
import {
  abonar, abrir, apartado, contado, crearCliente, crearPersona, crearProducto, entrarComo, filas, vaciar, ventaOk, type Persona,
} from '../apoyo/datos';

let admin: Persona, ana: Persona, otra: Persona, producto: number;

beforeAll(vaciar);
beforeEach(async () => {
  admin = await crearPersona('Admin', 'admin');
  ana = await crearPersona('Ana', 'vendedor', { ventas: ['ver', 'crear', 'editar'] });
  otra = await crearPersona('Otra', 'vendedor', { ventas: ['ver', 'crear'], caja: ['ver'] });
  producto = await crearProducto({ precio: 100 });
  await entrarComo(ana);
});

describe('corte', () => {
  it('lo esperado es el saldo inicial más todo el efectivo, sin tarjeta ni transferencia', async () => {
    const caja = await abrir(200);
    await ventaOk(contado(caja, [{ producto_id: producto, cantidad: 1 }], 100));
    await ventaOk(contado(caja, [{ producto_id: producto, cantidad: 1 }], 100, { metodo_pago: 'tarjeta' }));
    const nota = await ventaOk(apartado(caja, await crearCliente(), [{ producto_id: producto, cantidad: 1 }], 100, 30));
    await abonar(caja, nota, 20, { metodo_pago: 'transferencia' });
    await cancelarVenta(nota, 'Ya no la quiso', { monto: 10, metodo_pago: 'efectivo', sesion_caja_id: caja });
    expect(await cerrarCaja(caja, 300)).toEqual({ success: true, esperado: 320, diferencia: -20 });
    expect((await contado(caja, [{ producto_id: producto, cantidad: 1 }], 100)).error).toMatch(/caja/);
  });

  it('cada quien cierra la suya; un administrador, la de cualquiera', async () => {
    const caja = await abrir(50);
    await entrarComo(otra);
    expect((await cerrarCaja(caja, 50)).error).toBeTruthy();
    await entrarComo(admin);
    expect((await cerrarCaja(caja, 50)).error).toBeUndefined();
    expect((await filas('SELECT estado, cerrada_por FROM sesiones_caja WHERE id = ?', [caja]))[0]).toEqual({ estado: 'cerrada', cerrada_por: admin.id });
    expect((await getSesionesCaja()).find(s => s.id === caja)?.cerrada_por_nombre).toBe('Admin');
  });

  it('cerrar mientras se vende no deja dinero fuera del corte', async () => {
    const caja = await abrir(0);
    const ventas = Array.from({ length: 6 }, () => contado(caja, [{ producto_id: producto, cantidad: 1 }], 100));
    const [corte, ...rs] = await Promise.all([cerrarCaja(caja, 0), ...ventas]);
    expect(corte).toMatchObject({ success: true, esperado: rs.filter(r => r.error === undefined).length * 100 });
  });

  it('no se abren dos cajas a la vez', async () => {
    const rs = await Promise.all([abrirCaja(0), abrirCaja(0)]);
    expect(rs.filter(r => 'success' in r)).toHaveLength(1);
  });
});

describe('ingresos del día', () => {
  it('cuenta lo cobrado hoy aunque la caja sea de ayer, y no lo cobrado ayer', async () => {
    await vaciar();
    admin = await crearPersona('Admin', 'admin');
    producto = await crearProducto({ precio: 100 });
    const cliente = await crearCliente();
    await entrarComo(admin);
    const caja = await abrir(0);
    await filas('UPDATE sesiones_caja SET fecha_apertura = NOW() - INTERVAL 1 DAY WHERE id = ?', [caja]);

    const ayer = await ventaOk(contado(caja, [{ producto_id: producto, cantidad: 3 }], 300));
    await filas('UPDATE ventas SET creado_at = NOW() - INTERVAL 1 DAY WHERE id = ?', [ayer]);
    await ventaOk(contado(caja, [{ producto_id: producto, cantidad: 2 }], 200));
    const nota = await ventaOk(apartado(caja, cliente, [{ producto_id: producto, cantidad: 1 }], 100, 40));
    await filas('UPDATE abonos SET creado_at = NOW() - INTERVAL 1 DAY WHERE venta_id = ?', [nota]);
    await abonar(caja, nota, 25, { metodo_pago: 'tarjeta' });
    await cancelarVenta(nota, 'Ya no la quiso', { monto: 15, metodo_pago: 'efectivo', sesion_caja_id: caja });

    const r = await getResumenCajaHoy();
    expect(Object.fromEntries(Object.entries(r!).map(([k, v]) => [k, Number(v)]))).toEqual({
      ingresos_totales: 210, total_efectivo: 185, total_transferencia: 0, total_tarjeta: 25, num_ventas: 1,
    });
    // Ventas › Hoy tiene que sumar lo mismo.
    const dia = await getMovimientosDia(leerFiltrosVentas({ fecha: todayLocal() }));
    expect(dia.reduce((s, m) => s + m.importe, 0)).toBe(210);
  });
});
