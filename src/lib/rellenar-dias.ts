export interface IngresosDia { fecha: string; ventas: number; ingresos: number }

const MAX_DIAS = 1100; // unos 3 años: un rango más largo se deja sin rellenar

/** Agrega en 0 los días sin movimiento del rango, para que la gráfica no los salte. Sin datos, queda vacía. */
export function rellenarDias(filas: IngresosDia[], desde: string, hasta: string): IngresosDia[] {
  const inicio = Date.parse(`${desde}T00:00:00Z`), fin = Date.parse(`${hasta}T00:00:00Z`);
  const dias = Math.round((fin - inicio) / 86_400_000) + 1;
  if (filas.length === 0 || !(dias >= 1 && dias <= MAX_DIAS)) return filas;
  const porDia = new Map(filas.map(f => [f.fecha, f]));
  return Array.from({ length: dias }, (_, i) => {
    const fecha = new Date(inicio + i * 86_400_000).toISOString().slice(0, 10);
    return porDia.get(fecha) ?? { fecha, ventas: 0, ingresos: 0 };
  });
}
