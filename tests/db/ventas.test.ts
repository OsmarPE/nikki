import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cerrarCaja } from '@/actions/caja';
import { cancelarVenta } from '@/actions/ventas';
import {
  abonar, abrir, apartado, clave, contado, crearCliente, crearPersona, crearProducto, cuantas, entrarComo, filas, insertar, stock,
  vaciar, ventaOk, type Persona,
} from '../apoyo/datos';
import { enOtroNavegador } from '../apoyo/peticion';

let vendedor: Persona, caja: number, cliente: number, p100: number, p50: number;
const saldo = async (venta: number) =>
  Number((await filas('SELECT total - COALESCE((SELECT SUM(monto) FROM abonos WHERE venta_id = v.id), 0) AS s FROM ventas v WHERE id = ?', [venta]))[0].s);
const esperadoEnCaja = async (id: number) => Number((await filas('SELECT saldo_final_esperado AS s FROM sesiones_caja WHERE id = ?', [id]))[0].s);

beforeAll(vaciar);
beforeEach(async () => {
  vendedor = await crearPersona('Vende', 'vendedor', { ventas: ['ver', 'crear', 'editar'] });
  await entrarComo(vendedor);
  caja = await abrir(500);
  cliente = await crearCliente();
  p100 = await crearProducto({ precio: 100, stock: 10 });
  p50 = await crearProducto({ precio: 50, stock: 10 });
});

describe('vender', () => {
  it('descuenta piezas, deja el movimiento y suma el efectivo a la caja', async () => {
    const id = await ventaOk(contado(caja, [{ producto_id: p100, cantidad: 2 }, { producto_id: p50, cantidad: 1 }], 250));
    expect([await stock(p100), await stock(p50)]).toEqual([8, 9]);
    expect(await cuantas('detalles_ventas', 'venta_id = ?', [id])).toBe(2);
    expect(await cuantas('movimientos_inventario', `producto_id = ? AND tipo = 'salida' AND motivo = 'venta'`, [p100])).toBe(1);
    expect(await esperadoEnCaja(caja)).toBe(750);
  });

  it('cobra el precio de la base: si cambió, no guarda y avisa el actual', async () => {
    const r = await contado(caja, [{ producto_id: p100, cantidad: 1 }], 1);
    expect(r.error).toBeTruthy();
    expect(r.preciosActuales?.map(p => Number(p.precio))).toEqual([100]);
    expect(await cuantas('ventas', 'sesion_caja_id = ?', [caja])).toBe(0);
    expect(await stock(p100)).toBe(10);
  });

  it('no vende sin existencias ni productos dados de baja, y no deja nada a medias', async () => {
    const baja = await crearProducto({ precio: 10, activo: 0 });
    expect((await contado(caja, [{ producto_id: p50, cantidad: 1 }, { producto_id: p100, cantidad: 11 }], 1150)).error).toBeTruthy();
    expect((await contado(caja, [{ producto_id: p50, cantidad: 1 }, { producto_id: baja, cantidad: 1 }], 60)).error).toBeTruthy();
    expect([await stock(p50), await cuantas('ventas', 'sesion_caja_id = ?', [caja])]).toEqual([10, 0]);
  });

  it.each([0, -1, 1.5, NaN])('rechaza la cantidad %s', async cantidad => {
    expect((await contado(caja, [{ producto_id: p100, cantidad }], 100)).error).toBeTruthy();
  });

  it('el mismo intento repetido a la vez se registra una sola vez', async () => {
    const extra = { clave: clave() };
    const rs = await Promise.all([1, 2, 3, 4].map(() => contado(caja, [{ producto_id: p100, cantidad: 1 }], 100, extra)));
    expect(rs.map(r => r.error)).toEqual([undefined, undefined, undefined, undefined]);
    expect(await cuantas('ventas', 'sesion_caja_id = ?', [caja])).toBe(1);
    expect(await stock(p100)).toBe(9);
  });

  it('un reintento se reconoce aunque la caja ya se haya cerrado', async () => {
    const extra = { clave: clave() };
    const id = await ventaOk(contado(caja, [{ producto_id: p100, cantidad: 1 }], 100, extra));
    await cerrarCaja(caja, 600);
    expect(await contado(caja, [{ producto_id: p100, cantidad: 1 }], 100, extra)).toMatchObject({ yaRegistrada: true, ventaId: id });
    expect(await stock(p100)).toBe(9);
  });

  it('varias personas a la vez, cada una con su caja, no venden de más', async () => {
    const pocas = await crearProducto({ precio: 30, stock: 3 });
    const rs = await Promise.all(Array.from({ length: 6 }, () => enOtroNavegador(async () => {
      await entrarComo(await crearPersona('Otra', 'vendedor', { ventas: ['ver', 'crear'] }));
      const suya = await abrir();
      return contado(suya, [{ producto_id: p50, cantidad: 1 }, { producto_id: pocas, cantidad: 1 }], 80);
    })));
    expect(rs.filter(r => r.error === undefined)).toHaveLength(3);
    expect([await stock(pocas), await stock(p50)]).toEqual([0, 7]);
    expect(rs.filter(r => r.error !== undefined).every(r => /stock/i.test(r.error!))).toBe(true);
  });

  it('Nikkol no recibe el 20% aunque el navegador lo pida', async () => {
    const marca = await insertar('marcas', { nombre: 'Nikkol' });
    const nikkol = await crearProducto({ precio: 100, marca_id: marca });
    const pedir = (total: number) => contado(caja, [{ producto_id: nikkol, cantidad: 4 }], total, { productosConDescuento: [nikkol] });
    expect((await pedir(380)).error).toBeTruthy();
    expect((await pedir(400)).error).toBeUndefined();
  });
});

describe('permisos', () => {
  it('sin sesión, sin permiso o con una caja ajena no se vende', async () => {
    const linea = [{ producto_id: p100, cantidad: 1 }];
    await entrarComo(null);
    expect((await contado(caja, linea, 100)).error).toBe('Sin sesión.');
    await entrarComo(await crearPersona('Mira', 'vendedor', { ventas: ['ver'] }));
    expect((await contado(caja, linea, 100)).error).toMatch(/permiso/);
    await entrarComo(await crearPersona('Otra', 'vendedor', { ventas: ['ver', 'crear'] }));
    expect((await contado(caja, linea, 100)).error).toMatch(/caja/);
    expect(await stock(p100)).toBe(10);
  });

  it('la sesión deja de valer al desactivar la cuenta o cambiar la contraseña', async () => {
    await filas('UPDATE usuarios SET activo = 0 WHERE id = ?', [vendedor.id]);
    expect((await contado(caja, [{ producto_id: p100, cantidad: 1 }], 100)).error).toBe('Sin sesión.');
    await filas('UPDATE usuarios SET activo = 1, password_hash = ? WHERE id = ?', ['otro', vendedor.id]);
    expect((await contado(caja, [{ producto_id: p100, cantidad: 1 }], 100)).error).toBe('Sin sesión.');
  });
});

describe('abonos', () => {
  it('lleva el saldo, no acepta de más y liquida exacto con centavos', async () => {
    const raro = await crearProducto({ precio: 200.2 });
    const id = await ventaOk(apartado(caja, cliente, [{ producto_id: raro, cantidad: 1 }], 200.2, 100));
    expect(await saldo(id)).toBe(100.2);
    expect((await abonar(caja, id, 100.21)).error).toMatch(/saldo pendiente/);
    expect(await abonar(caja, id, 100.2)).toMatchObject({ success: true, saldo_pendiente: 0 });
    expect((await abonar(caja, id, 0.01)).error).toBeTruthy();
    expect(await esperadoEnCaja(caja)).toBe(700.2);
  });

  it('un abono reintentado se cobra una vez; dos distintos a la vez no rebasan el saldo', async () => {
    const id = await ventaOk(apartado(caja, cliente, [{ producto_id: p100, cantidad: 1 }], 100));
    const extra = { clave: clave() };
    const iguales = await Promise.all([1, 2, 3].map(() => abonar(caja, id, 40, extra)));
    expect(iguales.every(r => r.error === undefined)).toBe(true);
    expect(await saldo(id)).toBe(60);
    const distintos = await Promise.all([1, 2].map(() => abonar(caja, id, 60)));
    expect(distintos.filter(r => r.error === undefined)).toHaveLength(1);
    expect(await saldo(id)).toBe(0);
  });

  it('reintentar el abono que liquidó la nota regresa el mismo, no un error', async () => {
    const id = await ventaOk(apartado(caja, cliente, [{ producto_id: p100, cantidad: 1 }], 100));
    const extra = { clave: clave() };
    await abonar(caja, id, 100, extra);
    expect(await abonar(caja, id, 100, extra)).toMatchObject({ success: true, yaRegistrado: true, saldo_pendiente: 0 });
    expect(await cuantas('abonos', 'venta_id = ?', [id])).toBe(1);
  });

  it('un apartado necesita clienta', async () => {
    expect((await apartado(caja, 0, [{ producto_id: p100, cantidad: 1 }], 100)).error).toMatch(/cliente/);
  });
});

describe('cancelar', () => {
  it('regresa las piezas, conserva lo abonado y resta lo devuelto', async () => {
    const id = await ventaOk(apartado(caja, cliente, [{ producto_id: p100, cantidad: 3 }], 300, 120));
    expect((await cancelarVenta(id, 'x')).error).toMatch(/motivo/);
    expect((await cancelarVenta(id, 'Ya no la quiso', { monto: 121, metodo_pago: 'efectivo', sesion_caja_id: caja })).error).toBeTruthy();
    expect((await cancelarVenta(id, 'Ya no la quiso', { monto: 50, metodo_pago: 'efectivo', sesion_caja_id: caja })).error).toBeUndefined();
    expect(await stock(p100)).toBe(10);
    expect(await esperadoEnCaja(caja)).toBe(500 + 120 - 50);
    expect((await cancelarVenta(id, 'Otra vez')).error).toMatch(/ya está cancelada/);
    expect((await abonar(caja, id, 10)).error).toMatch(/cancelada/);
    expect(await stock(p100)).toBe(10);
  });

  it('no cancela ventas de contado ni notas liquidadas', async () => {
    const venta = await ventaOk(contado(caja, [{ producto_id: p100, cantidad: 1 }], 100));
    const liquidada = await ventaOk(apartado(caja, cliente, [{ producto_id: p50, cantidad: 1 }], 50, 50));
    expect((await cancelarVenta(venta, 'Prueba')).error).toBeTruthy();
    expect((await cancelarVenta(liquidada, 'Prueba')).error).toMatch(/liquidada/);
  });
});

describe('cambiar productos', () => {
  it('cancela la nota vieja y pasa sus abonos a la nueva sin mover el dinero de la caja', async () => {
    const vieja = await ventaOk(apartado(caja, cliente, [{ producto_id: p100, cantidad: 10 }], 1000, 60));
    const nueva = await ventaOk(apartado(caja, cliente, [{ producto_id: p100, cantidad: 1 }, { producto_id: p50, cantidad: 1 }], 150, 0, { sustituyeA: vieja }));
    expect([await stock(p100), await stock(p50)]).toEqual([9, 9]);
    expect(await saldo(nueva)).toBe(90);
    expect(await cuantas('abonos', 'venta_id = ?', [vieja])).toBe(0);
    expect((await filas('SELECT estado, sustituida_por FROM ventas WHERE id = ?', [vieja]))[0]).toMatchObject({ estado: 'cancelada', sustituida_por: nueva });
    expect(await esperadoEnCaja(caja)).toBe(560);
  });
});
