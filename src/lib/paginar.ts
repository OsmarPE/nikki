import type { RowDataPacket } from 'mysql2';
import pool from '@/lib/db';
import { POR_PAGINA, type Pagina } from '@/lib/pagina';

/** Para buscar texto tal cual: en LIKE, % y _ son comodines. */
export const contiene = (texto: string) => `%${texto.trim().replace(/[\\%_]/g, '\\$&')}%`;

/** `items` recibe LIMIT y OFFSET al final de sus parámetros; `conteo` devuelve una columna `n`. */
export async function paginar<T>(
  items: string, conteo: string, params: unknown[], pagina: number, porPagina = POR_PAGINA,
): Promise<Pagina<T>> {
  const leer = async (p: number) => (await pool.query<RowDataPacket[]>(items, [...params, porPagina, p * porPagina]))[0];
  const [filas, [[{ n }]]] = await Promise.all([leer(pagina), pool.query<RowDataPacket[]>(conteo, params)]);
  const total = Number(n);
  const ultima = Math.max(0, Math.ceil(total / porPagina) - 1);
  if (pagina <= ultima) return { items: filas as T[], total, pagina };
  return { items: (await leer(ultima)) as T[], total, pagina: ultima };
}
