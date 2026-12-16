// Página de una lista que se consulta por partes (ver lib/paginar.ts). Sin base de datos: lo usa el navegador.
export const POR_PAGINA = 20;

export interface Pagina<T> {
  items: T[];
  total: number;
  /** La que de verdad se devolvió (0-based): si se pidió una que ya no existe, es la última. */
  pagina: number;
}
