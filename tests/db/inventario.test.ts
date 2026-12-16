import { beforeAll, describe, expect, it } from 'vitest';
import { eliminarMovimiento, registrarMovimientosBatch, type MovimientoBatchLinea } from '@/actions/inventario';
import { cancelarVenta } from '@/actions/ventas';
import { abrir, apartado, crearCliente, crearPersona, crearProducto, entrarComo, filas, stock, vaciar, ventaOk, type Persona } from '../apoyo/datos';

let admin: Persona, vendedor: Persona, producto: number;
const mover = (linea: Partial<MovimientoBatchLinea>, notas?: string) => registrarMovimientosBatch({
  lineas: [{ producto_id: producto, tipo: 'entrada', motivo: 'compra', cantidad: 5, ...linea }], referencia: 'F-1', notas,
});

beforeAll(async () => {
  await vaciar();
  admin = await crearPersona('Admin', 'admin');
  vendedor = await crearPersona('Vende', 'vendedor', { inventario: ['ver', 'crear'] });
  producto = await crearProducto({ precio: 100, stock: 10 });
});

describe('inventario', () => {
  it('un vendedor registra entradas, no salidas ni borrados', async () => {
    await entrarComo(vendedor);
    expect((await mover({})).error).toBeUndefined();
    expect(await stock(producto)).toBe(15);
    expect((await mover({ tipo: 'salida', motivo: 'ajuste' }, 'Se rompió')).error).toMatch(/administrador/);
    const [m] = await filas('SELECT id FROM movimientos_inventario ORDER BY id DESC LIMIT 1');
    expect((await eliminarMovimiento(m.id)).error).toMatch(/administrador/);
    expect(await stock(producto)).toBe(15);
  });

  it('una salida pide el motivo y no deja existencias negativas', async () => {
    await entrarComo(admin);
    expect((await mover({ tipo: 'salida', motivo: 'ajuste' })).error).toMatch(/motivo/);
    expect((await mover({ tipo: 'salida', motivo: 'ajuste', cantidad: 999 }, 'Conteo')).error).toMatch(/insuficiente/);
    expect((await mover({ tipo: 'salida', motivo: 'ajuste' }, 'Conteo')).error).toBeUndefined();
    expect(await stock(producto)).toBe(10);
  });

  it('no se borran los movimientos de una venta ni los de una nota cancelada', async () => {
    await entrarComo(admin);
    const nota = await ventaOk(apartado(await abrir(), await crearCliente(), [{ producto_id: producto, cantidad: 1 }], 100));
    expect((await cancelarVenta(nota, 'Ya no la quiso')).error).toBeUndefined();
    const movs = await filas('SELECT id FROM movimientos_inventario ORDER BY id DESC LIMIT 2');
    for (const m of movs) expect((await eliminarMovimiento(m.id)).error).toBeTruthy();
    expect(await stock(producto)).toBe(10);
  });
});
