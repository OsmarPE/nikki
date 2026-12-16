import { afterEach, describe, expect, it, vi } from 'vitest';
import { centavos, formatDate, monthStartLocal, parseMySQL, toLocalDateKey, todayLocal } from '@/lib/utils';
import { contiene } from '@/lib/paginar';

afterEach(() => void vi.useRealTimers());

describe('fechas en hora de México', () => {
  it('una venta de las 11 de la noche sigue siendo de ese día', () => {
    expect(toLocalDateKey('2026-12-17 05:30:00')).toBe('2026-12-16');
    expect(formatDate('2026-12-17 05:30:00')).toBe('16/12/2026');
    expect(toLocalDateKey('2026-12-17 06:00:00')).toBe('2026-12-17');
  });
  it('hoy y primer día del mes, en la noche del último día', () => {
    vi.useFakeTimers({ now: new Date('2027-01-01T04:00:00Z') });
    expect(todayLocal()).toBe('2026-12-31');
    expect(monthStartLocal()).toBe('2026-12-01');
  });
  it('lo que no es fecha se muestra como —', () => {
    expect(formatDate(null)).toBe('—');
    expect(parseMySQL(undefined).getTime()).toBeNaN();
  });
});

it('centavos evita los residuos de los decimales', () => {
  expect(200.2 - 100).not.toBe(100.2);
  expect(centavos(200.2) - centavos(100)).toBe(centavos(100.2));
});

it('la búsqueda trata % y _ como texto', () => {
  expect(contiene(' 50%_a\\ ')).toBe('%50\\%\\_a\\\\%');
});
