import { expect, it } from 'vitest';
import { rellenarDias } from '@/lib/rellenar-dias';
import { contar, formatDateTimeShort } from '@/lib/utils';

const dia = (fecha: string, ingresos: number) => ({ fecha, ventas: 1, ingresos });

it('agrega los días sin movimiento y conserva el total', () => {
  const r = rellenarDias([dia('2026-11-30', 5), dia('2026-12-02', 7)], '2026-11-29', '2026-12-03');
  expect(r.map(d => [d.fecha, d.ingresos])).toEqual([
    ['2026-11-29', 0], ['2026-11-30', 5], ['2026-12-01', 0], ['2026-12-02', 7], ['2026-12-03', 0],
  ]);
});

it('sin datos, con rango inválido o enorme no inventa días', () => {
  const filas = [dia('2026-12-02', 7)];
  expect(rellenarDias([], '2026-12-01', '2026-12-31')).toEqual([]);
  expect(rellenarDias(filas, '2026-99-99', '2026-12-31')).toBe(filas);
  expect(rellenarDias(filas, '2026-12-31', '2026-12-01')).toBe(filas);
  expect(rellenarDias(filas, '1900-01-01', '2026-12-31')).toBe(filas);
});

it('singular, plural y fecha corta con hora de México', () => {
  expect([contar(1, 'pza', 'pzas'), contar('0', 'pza', 'pzas'), contar(null, 'pza', 'pzas')]).toEqual(['1 pza', '0 pzas', '0 pzas']);
  expect(formatDateTimeShort('2026-12-17 05:30:00')).toMatch(/^16 dic 2026, 11:30/);
  expect(formatDateTimeShort(null)).toBe('—');
});
