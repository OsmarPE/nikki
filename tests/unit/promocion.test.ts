import { describe, expect, it } from 'vitest';
import { calcularCandidatosDescuento, calcularCarrito } from '@/lib/promocion';
import type { Producto } from '@/types';

const p = (id: number, precio: number, extra: Partial<Producto> = {}) =>
  ({ id, nombre: `P${id}`, precio, precio_descuento: null, marca_nombre: 'Otra', ...extra }) as Producto;
const l = (producto: Producto, cantidad: number) => ({ producto, cantidad });

describe('promoción del 20% desde la 4ª pieza', () => {
  it('con 3 piezas no hay nada que ofrecer', () => {
    const c = [l(p(1, 100), 3)];
    expect(calcularCandidatosDescuento(c)).toEqual([]);
    expect(calcularCarrito(c, [1]).total).toBe(300);
  });
  it('solo las piezas que pasan de 3 llevan descuento', () => {
    expect(calcularCarrito([l(p(1, 100), 5)], [1])).toMatchObject({ total: 460, descuento_total: 40, promocion_aplicada: true });
  });
  it('sin marcar el producto no se aplica', () => {
    expect(calcularCarrito([l(p(1, 100), 5)]).total).toBe(500);
  });
  it('Nikkol y lo ya rebajado cuentan para llegar a 4, pero no reciben el 20%', () => {
    const c = [l(p(1, 100, { marca_nombre: 'NIKKOL' }), 2), l(p(2, 100, { precio_descuento: 80 }), 1), l(p(3, 50), 1)];
    expect(calcularCandidatosDescuento(c).map(x => x.producto_id)).toEqual([3]);
    expect(calcularCarrito(c, [1, 2, 3]).total).toBe(200 + 80 + 40);
  });
  it('un precio_descuento "0.00" de MySQL no regala la pieza', () => {
    expect(calcularCarrito([l(p(1, 100, { precio_descuento: '0.00' as unknown as number }), 1)]).total).toBe(100);
  });
  it('el descuento adicional va sobre el total ya promocionado', () => {
    expect(calcularCarrito([l(p(1, 100), 4)], [1], 10)).toMatchObject({ subtotal: 380, descuento_global_monto: 38, total: 342 });
  });
});
