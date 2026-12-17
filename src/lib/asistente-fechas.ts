// Los periodos se calculan aquí y se le dan hechos a la IA: los modelos se equivocan con el calendario.
const sumar = (dia: string, n: number) => {
  const d = new Date(`${dia}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** "jueves 17 de diciembre de 2026" */
export const diaEscrito = (dia: string) => new Date(`${dia}T00:00:00Z`)
  .toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(',', '');

/** `hoy` = "2026-12-17". Las semanas van de lunes a domingo. */
export function periodos(hoy: string): Record<string, { desde: string; hasta: string }> {
  const diaSemana = (new Date(`${hoy}T00:00:00Z`).getUTCDay() + 6) % 7; // lunes = 0
  const lunes = sumar(hoy, -diaSemana);
  const mes = `${hoy.slice(0, 7)}-01`;
  const finMesPasado = sumar(mes, -1);
  const anio = Number(hoy.slice(0, 4));
  return {
    'hoy':            { desde: hoy, hasta: hoy },
    'ayer':           { desde: sumar(hoy, -1), hasta: sumar(hoy, -1) },
    'esta semana':    { desde: lunes, hasta: hoy },
    'semana pasada':  { desde: sumar(lunes, -7), hasta: sumar(lunes, -1) },
    'últimos 7 días': { desde: sumar(hoy, -6), hasta: hoy },
    'últimos 30 días': { desde: sumar(hoy, -29), hasta: hoy },
    'este mes':       { desde: mes, hasta: hoy },
    'mes pasado':     { desde: `${finMesPasado.slice(0, 7)}-01`, hasta: finMesPasado },
    'este año':       { desde: `${anio}-01-01`, hasta: hoy },
    'año pasado':     { desde: `${anio - 1}-01-01`, hasta: `${anio - 1}-12-31` },
  };
}
