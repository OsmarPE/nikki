import { describe, expect, it } from 'vitest';
import { leerFiltrosVentas, urlVentas, type FiltrosVentas } from '@/lib/ventas-filtros';

const vacio: FiltrosVentas = { vista: 'ventas', busqueda: '', metodos: [], estados: [], fecha: '', pagina: 0 };
const ida = (f: FiltrosVentas) => leerFiltrosVentas(Object.fromEntries(new URL(urlVentas(f), 'http://x').searchParams));

describe('filtros de Ventas en la dirección', () => {
  it('sin filtros queda la dirección limpia', () => {
    expect(urlVentas(vacio)).toBe('/ventas');
    expect(leerFiltrosVentas({})).toEqual(vacio);
  });
  it('lo que se escribe es lo que se lee', () => {
    const f: FiltrosVentas = {
      vista: 'abonos', busqueda: 'Ana & Co. 50%', metodos: ['efectivo', 'tarjeta'], estados: ['parcial'], fecha: '2026-12-16', pagina: 3,
    };
    expect(ida(f)).toEqual(f);
  });
  it('lo inválido se ignora', () => {
    expect(leerFiltrosVentas({
      vista: 'x', metodo: 'cheque,efectivo', estado: "'; DROP", fecha: '2026-02-31', p: '-4', q: ['a', 'b'],
    })).toEqual({ ...vacio, metodos: ['efectivo'], busqueda: 'a' });
    expect(leerFiltrosVentas({ p: '1e9' }).pagina).toBe(0);
    expect(leerFiltrosVentas({ q: 'x'.repeat(500) }).busqueda).toHaveLength(100);
  });
});
