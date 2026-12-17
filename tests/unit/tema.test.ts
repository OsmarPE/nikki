import { afterEach, describe, expect, it, vi } from 'vitest';
import { TEMA_INIT_SCRIPT, esOscuro, leerColor, leerModo } from '@/lib/tema';

// Corre el script del <head> con un navegador simulado.
function abrir(pathname: string, guardado: Record<string, string>, dispositivoOscuro = false) {
  const clases = new Set<string>();
  const dataset: Record<string, string> = {};
  vi.stubGlobal('location', { pathname });
  vi.stubGlobal('localStorage', { getItem: (k: string) => guardado[k] ?? null });
  vi.stubGlobal('matchMedia', () => ({ matches: dispositivoOscuro }));
  vi.stubGlobal('document', { documentElement: { classList: { add: (c: string) => clases.add(c) }, dataset } });
  new Function(TEMA_INIT_SCRIPT)();
  return { oscuro: clases.has('dark'), color: dataset.color };
}

afterEach(() => vi.unstubAllGlobals());

describe('tema del panel', () => {
  it('sin nada guardado o con valores inválidos queda claro y negro', () => {
    expect(leerModo(null)).toBe('claro');
    expect(leerColor('fucsia')).toBe('negro');
    expect(abrir('/ventas', {}, true)).toEqual({ oscuro: false, color: undefined });
    expect(abrir('/ventas', { 'nikki:color': 'fucsia' })).toEqual({ oscuro: false, color: undefined });
  });

  it('automático sigue al dispositivo', () => {
    expect(esOscuro('auto', true)).toBe(true);
    expect(esOscuro('auto', false)).toBe(false);
    expect(abrir('/ventas', { 'nikki:modo': 'auto' }, true).oscuro).toBe(true);
    expect(abrir('/ventas', { 'nikki:modo': 'auto' }, false).oscuro).toBe(false);
  });

  it('se aplica en el panel, pero no en el login ni en la nota de la clienta', () => {
    const guardado = { 'nikki:modo': 'oscuro', 'nikki:color': 'rosa' };
    expect(abrir('/caja', guardado)).toEqual({ oscuro: true, color: 'rosa' });
    for (const ruta of ['/login', '/nota/12-abc', '/sin-acceso']) {
      expect(abrir(ruta, guardado)).toEqual({ oscuro: false, color: undefined });
    }
  });
});
