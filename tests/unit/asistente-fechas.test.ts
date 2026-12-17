import { describe, expect, it } from 'vitest';
import { diaEscrito, periodos } from '@/lib/asistente-fechas';

describe('periodos del asistente', () => {
  it('a media semana', () => {
    const p = periodos('2026-12-17'); // jueves
    expect(p['esta semana']).toEqual({ desde: '2026-12-14', hasta: '2026-12-17' });
    expect(p['semana pasada']).toEqual({ desde: '2026-12-07', hasta: '2026-12-13' });
    expect(p['mes pasado']).toEqual({ desde: '2026-11-01', hasta: '2026-11-30' });
    expect(p['últimos 7 días']).toEqual({ desde: '2026-12-11', hasta: '2026-12-17' });
  });
  it('el día de la semana es el correcto', () => {
    expect(diaEscrito('2026-12-17')).toBe('jueves 17 de diciembre de 2026');
  });
  it('domingo cierra la semana y enero regresa al año anterior', () => {
    const p = periodos('2027-01-03'); // domingo
    expect(p['esta semana']).toEqual({ desde: '2026-12-28', hasta: '2027-01-03' });
    expect(p['mes pasado']).toEqual({ desde: '2026-12-01', hasta: '2026-12-31' });
    expect(p['año pasado']).toEqual({ desde: '2026-01-01', hasta: '2026-12-31' });
  });
});
