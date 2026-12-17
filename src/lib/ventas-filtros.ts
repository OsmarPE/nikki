// Filtros de la lista de Ventas. Viven en la URL (/ventas?q=…&estado=…&p=2): la consulta se hace en
// SQL sobre todas las ventas, y al regresar de una nota la lista sigue donde estaba.
import type { EstadoPago } from '@/lib/ventas-lista';

export const METODOS = ['efectivo', 'transferencia', 'tarjeta'] as const;
export type Metodo = (typeof METODOS)[number];
export const ESTADOS: readonly EstadoPago[] = ['pagada', 'parcial', 'pendiente', 'cancelada'];

export interface FiltrosVentas {
  vista: 'ventas' | 'abonos';
  busqueda: string;
  metodos: Metodo[];
  estados: EstadoPago[];
  /** Día de México, "2026-12-16"; '' = todos. Con un día elegido se muestra lo que entró ese día. */
  fecha: string;
  /** 0-based. */
  pagina: number;
}

export type ParametrosUrl = Record<string, string | string[] | undefined>;

const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/** Página 0-based a partir de ?p= (1-based). */
export function leerPagina(v: string | string[] | undefined): number {
  const n = Number(uno(v));
  return Number.isSafeInteger(n) && n > 0 && n < 1_000_000 ? n - 1 : 0;
}

export const leerBusqueda = (v: string | string[] | undefined) => uno(v).slice(0, 100);

export function esFecha(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().startsWith(v);
}

export function leerFiltrosVentas(sp: ParametrosUrl): FiltrosVentas {
  const lista = (v: string | string[] | undefined) => uno(v).split(',');
  const fecha = uno(sp.fecha);
  return {
    vista: uno(sp.vista) === 'abonos' ? 'abonos' : 'ventas',
    busqueda: leerBusqueda(sp.q),
    metodos: METODOS.filter(m => lista(sp.metodo).includes(m)),
    estados: ESTADOS.filter(e => lista(sp.estado).includes(e)),
    fecha: esFecha(fecha) ? fecha : '',
    pagina: leerPagina(sp.p),
  };
}

export function urlVentas(f: FiltrosVentas): string {
  const q = new URLSearchParams();
  if (f.vista === 'abonos') q.set('vista', 'abonos');
  if (f.busqueda) q.set('q', f.busqueda);
  if (f.metodos.length) q.set('metodo', f.metodos.join(','));
  if (f.estados.length) q.set('estado', f.estados.join(','));
  if (f.fecha) q.set('fecha', f.fecha);
  if (f.pagina > 0) q.set('p', String(f.pagina + 1));
  return q.size ? `/ventas?${q}` : '/ventas';
}
