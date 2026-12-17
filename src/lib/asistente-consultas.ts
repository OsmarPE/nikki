import { z } from 'zod';
import type { RowDataPacket } from 'mysql2';
import pool from '@/lib/db';
import { getSession } from '@/lib/auth';
import { contiene } from '@/lib/paginar';
import { esFecha } from '@/lib/ventas-filtros';
import { centavos, formatDate } from '@/lib/utils';
import { getCuentasPorCobrar, getDashboardByRange } from '@/actions/ventas';

// Lo ÚNICO que la IA puede consultar. Reglas para agregar una consulta:
// - Solo lectura. La IA nunca escribe ni manda SQL: elige una consulta y sus parámetros.
// - Lo que se devuelve sale a un proveedor externo: nunca teléfonos, correos ni notas escritas a mano.
// - Los totales se calculan aquí, no los suma el modelo, y con el mismo criterio que las pantallas.

/** Error cuyo mensaje sí puede leer la IA (para que corrija sus parámetros). */
export class ErrorConsulta extends Error {}

const MAX_DIAS = 1100;
const DIAS_CON_DETALLE = 62;

const fecha = z.string().refine(esFecha, 'Fecha inválida; usa YYYY-MM-DD').describe('Día de México, YYYY-MM-DD');
const limite = z.number().int().min(1).max(50).optional().describe('Filas a devolver (10 si se omite)');
const rango = { desde: fecha, hasta: fecha };

const pesos = (n: unknown) => centavos(Number(n ?? 0)) / 100;
const dia = (d: string) => formatDate(`${d} 12:00:00`);
const periodo = (i: { desde: string; hasta: string }) => (i.desde === i.hasta ? dia(i.desde) : `${dia(i.desde)} al ${dia(i.hasta)}`);

function revisarRango({ desde, hasta }: { desde: string; hasta: string }): number {
  const dias = Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000) + 1;
  if (dias < 1) throw new ErrorConsulta('"desde" debe ser anterior o igual a "hasta".');
  if (dias > MAX_DIAS) throw new ErrorConsulta(`El periodo no puede pasar de ${MAX_DIAS} días.`);
  return dias;
}

interface Consulta<S extends z.ZodObject = z.ZodObject> {
  nombre: string;
  descripcion: string;
  esquema: S;
  /** Lo que se muestra debajo de la respuesta. Lo arma el sistema, no la IA. */
  etiqueta: (i: z.infer<S>) => string;
  /** Preguntas que suelen seguir. Son fijas: no gastan IA. */
  siguientes: string[];
  ejecutar: (i: z.infer<S>) => Promise<object>;
}

/** Agrega la revisión de permisos, para que ninguna consulta se quede sin ella. */
function consulta<S extends z.ZodObject>(c: Consulta<S>): Consulta<S> {
  return {
    ...c,
    ejecutar: async (i) => {
      if ((await getSession())?.rol !== 'admin') throw new ErrorConsulta('Sin permiso.');
      return c.ejecutar(i);
    },
  };
}

// ─── Ventas y cobros ──────────────────────────────────────────────────────────
export const resumenVentas = consulta({
  nombre: 'resumen_ventas',
  descripcion:
    'Totales de un periodo: número de ventas, piezas, valor vendido, ticket promedio y dinero cobrado (total, por método de pago y por día). ' +
    '"vendido" es el valor de las notas hechas en el periodo aunque se deban; "cobrado" es el dinero que entró: ventas de contado más abonos, menos devoluciones. ' +
    'Lo que se debe de esas notas es SOLO "falta_por_pagar_hoy": "apartados.vendido" ya incluye lo abonado. ' +
    'Para comparar dos periodos, llámala una vez por cada uno.',
  esquema: z.object(rango),
  siguientes: [
    '¿Qué productos se vendieron más?',
    '¿Quién vendió más este mes?',
    '¿Cómo vamos contra el mes pasado?',
  ],
  etiqueta: i => `Ventas y cobros: ${periodo(i)}`,
  ejecutar: async (i) => {
    const dias = revisarRango(i);
    const d = await getDashboardByRange(i.desde, i.hasta);
    if (!d) throw new ErrorConsulta('No se pudo consultar ese periodo.');
    const [[tipos], [metodos], [[apartados]]] = await Promise.all([
      pool.query<RowDataPacket[]>(
        `SELECT tipo_venta, COUNT(*) AS notas, SUM(total) AS vendido FROM ventas
         WHERE estado = 'activa' AND DATE(creado_at - INTERVAL 6 HOUR) BETWEEN ? AND ?
         GROUP BY tipo_venta`, [i.desde, i.hasta]),
      // Mismo criterio que "Ingresos" del Dashboard: los abonos de notas canceladas sí cuentan.
      pool.query<RowDataPacket[]>(
        `SELECT metodo_pago, SUM(monto) AS monto FROM (
           SELECT metodo_pago, total AS monto FROM ventas
           WHERE estado = 'activa' AND tipo_venta = 'contado' AND DATE(creado_at - INTERVAL 6 HOUR) BETWEEN ? AND ?
           UNION ALL
           SELECT metodo_pago, monto FROM abonos WHERE DATE(creado_at - INTERVAL 6 HOUR) BETWEEN ? AND ?
         ) cobros GROUP BY metodo_pago ORDER BY monto DESC`, [i.desde, i.hasta, i.desde, i.hasta]),
      // Lo abonado HASTA HOY a los apartados hechos en el periodo.
      pool.query<RowDataPacket[]>(
        `SELECT SUM(a.monto) AS abonado FROM abonos a JOIN ventas v ON v.id = a.venta_id
         WHERE v.estado = 'activa' AND v.tipo_venta = 'credito' AND DATE(v.creado_at - INTERVAL 6 HOUR) BETWEEN ? AND ?`,
        [i.desde, i.hasta]),
    ]);
    const deTipo = (t: string) => {
      const r = tipos.find(x => x.tipo_venta === t);
      return { notas: Number(r?.notas ?? 0), vendido: pesos(r?.vendido) };
    };
    return {
      ...i,
      ventas: d.total_ventas,
      piezas: d.productos_vendidos,
      vendido: pesos(tipos.reduce((s, r) => s + Number(r.vendido), 0)),
      contado: deTipo('contado'),
      apartados: {
        ...deTipo('credito'),
        abonado_hasta_hoy: pesos(apartados.abonado),
        falta_por_pagar_hoy: pesos(deTipo('credito').vendido - pesos(apartados.abonado)),
      },
      ticket_promedio: pesos(d.ticket_promedio),
      cobrado: pesos(d.total_ingresos),
      cobrado_por_metodo: Object.fromEntries(metodos.map(r => [r.metodo_pago ?? 'sin método', pesos(r.monto)])),
      por_dia: dias <= DIAS_CON_DETALLE
        ? d.ventas_por_dia.map(x => ({ fecha: x.fecha, ventas: x.ventas, cobrado: pesos(x.ingresos) }))
        : `Se omite: el periodo pasa de ${DIAS_CON_DETALLE} días.`,
    };
  },
});

// ─── Qué y quién vende más ────────────────────────────────────────────────────
// `por` viene de la IA: solo se usa para elegir uno de estos textos, nunca se pega en el SQL.
const POR_PIEZA = {
  producto:  { id: 'p.id',   nombre: 'p.nombre' },
  marca:     { id: 'm.id',   nombre: "COALESCE(m.nombre, 'Sin marca')" },
  categoria: { id: 'cat.id', nombre: "COALESCE(cat.nombre, 'Sin categoría')" },
  coleccion: { id: 'col.id', nombre: "COALESCE(col.nombre, 'Sin colección')" },
} as const;
const POR_NOTA = {
  vendedor: { id: 'u.id', nombre: 'u.nombre' },
  cliente:  { id: 'c.id', nombre: "COALESCE(c.nombre, 'Sin clienta registrada')" },
} as const;

export const rankingVentas = consulta({
  nombre: 'ranking_ventas',
  descripcion:
    'Qué productos, marcas, categorías, colecciones, vendedores o clientas vendieron o compraron más (o menos) en un periodo. ' +
    'Solo aparece lo que tuvo al menos una venta.',
  esquema: z.object({
    ...rango,
    por: z.enum(['producto', 'marca', 'categoria', 'coleccion', 'vendedor', 'cliente']),
    ordenar_por: z.enum(['piezas', 'importe']).optional().describe('importe si se omite'),
    sentido: z.enum(['mas', 'menos']).optional().describe('mas si se omite'),
    limite,
  }),
  siguientes: [
    '¿Cuántas piezas quedan de lo más vendido?',
    '¿Qué marca se vende más este mes?',
    '¿Qué clientas han comprado más este año?',
  ],
  etiqueta: i => `Ventas por ${{ categoria: 'categoría', coleccion: 'colección', cliente: 'clienta' }[i.por as string] ?? i.por}: ${periodo(i)}`,
  ejecutar: async (i) => {
    revisarRango(i);
    const orden = `${i.ordenar_por === 'piezas' ? 'piezas' : 'importe'} ${i.sentido === 'menos' ? 'ASC' : 'DESC'}, nombre ASC`;
    const donde = `v.estado = 'activa' AND DATE(v.creado_at - INTERVAL 6 HOUR) BETWEEN ? AND ?`;
    const porNota = i.por === 'vendedor' || i.por === 'cliente';
    let sql: string;
    if (i.por === 'vendedor' || i.por === 'cliente') {
      const g = POR_NOTA[i.por];
      sql = `SELECT ${g.nombre} AS nombre, COUNT(*) AS notas, SUM(d.piezas) AS piezas, SUM(v.total) AS importe
        FROM ventas v
        JOIN usuarios u ON u.id = v.usuario_id
        LEFT JOIN clientes c ON c.id = v.cliente_id
        LEFT JOIN (SELECT venta_id, SUM(cantidad) AS piezas FROM detalles_ventas GROUP BY venta_id) d ON d.venta_id = v.id
        WHERE ${donde} GROUP BY ${g.id}, nombre`;
    } else {
      const g = POR_PIEZA[i.por];
      sql = `SELECT ${g.nombre} AS nombre, COUNT(DISTINCT v.id) AS notas, SUM(dv.cantidad) AS piezas, SUM(dv.subtotal) AS importe
        FROM detalles_ventas dv
        JOIN ventas v    ON v.id = dv.venta_id
        JOIN productos p ON p.id = dv.producto_id
        LEFT JOIN marcas m       ON m.id = p.marca_id
        LEFT JOIN categorias cat ON cat.id = p.categoria_id
        LEFT JOIN colecciones col ON col.id = p.coleccion_id
        WHERE ${donde} GROUP BY ${g.id}, nombre`;
    }
    const [rows] = await pool.query<RowDataPacket[]>(`${sql} ORDER BY ${orden} LIMIT ?`, [i.desde, i.hasta, i.limite ?? 10]);
    return {
      desde: i.desde, hasta: i.hasta, por: i.por,
      importe_es: porNota ? 'total final de las notas' : 'antes del descuento adicional de la nota; puede sumar más que lo vendido',
      filas: rows.map(r => ({ nombre: r.nombre, notas: Number(r.notas), piezas: Number(r.piezas ?? 0), importe: pesos(r.importe) })),
    };
  },
});

// ─── Cuentas por cobrar ───────────────────────────────────────────────────────
export const cuentasPorCobrar = consulta({
  nombre: 'cuentas_por_cobrar',
  descripcion:
    'Lo que deben HOY las clientas por sus apartados, con cada clienta sumada en una sola fila. "dias_sin_abonar" es el de su nota más atrasada: ' +
    'días desde el último abono, o desde la venta si nunca ha abonado. No sirve para saber cuánto se debía en una fecha pasada.',
  esquema: z.object({
    clienta: z.string().max(100).optional().describe('Parte del nombre, para buscar a una persona'),
    min_dias_sin_abonar: z.number().int().min(0).optional(),
    ordenar_por: z.enum(['saldo', 'dias_sin_abonar']).optional().describe('saldo si se omite'),
    limite,
  }),
  siguientes: [
    '¿Quién lleva más tiempo sin abonar?',
    '¿Cuánto me deben en total?',
    '¿Cuánto se cobró esta semana?',
  ],
  etiqueta: i => ['Cuentas por cobrar de hoy', i.clienta && `"${i.clienta}"`,
    i.min_dias_sin_abonar && `${i.min_dias_sin_abonar}+ días sin abonar`].filter(Boolean).join(', '),
  ejecutar: async (i) => {
    const normal = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    const busca = normal(i.clienta ?? '');
    const cuentas = (await getCuentasPorCobrar()).filter(c =>
      normal(c.cliente_nombre).includes(busca) && c.dias_sin_abonar >= (i.min_dias_sin_abonar ?? 0));

    const porClienta = new Map<number, { clienta: string; notas: number; saldo: number; dias_sin_abonar: number }>();
    for (const c of cuentas) {
      const fila = porClienta.get(c.cliente_id) ?? { clienta: c.cliente_nombre, notas: 0, saldo: 0, dias_sin_abonar: 0 };
      fila.notas += 1;
      fila.saldo = pesos(fila.saldo + Number(c.saldo_pendiente));
      fila.dias_sin_abonar = Math.max(fila.dias_sin_abonar, c.dias_sin_abonar);
      porClienta.set(c.cliente_id, fila);
    }
    const campo = i.ordenar_por ?? 'saldo';
    const filas = [...porClienta.values()].sort((a, b) => b[campo] - a[campo]);
    return {
      saldo_total: pesos(filas.reduce((s, f) => s + f.saldo, 0)),
      clientas: filas.length,
      notas: cuentas.length,
      filas: filas.slice(0, i.limite ?? 10),
    };
  },
});

// ─── Inventario ───────────────────────────────────────────────────────────────
export const inventario = consulta({
  nombre: 'consultar_inventario',
  descripcion:
    'Existencias y precios ACTUALES de los productos activos. Con stock_maximo se encuentra lo agotado (0) o lo que se está agotando. ' +
    'Los totales son de todos los productos que cumplen los filtros, aunque solo se devuelvan algunas filas. No hay costos de compra, así que no se puede calcular la ganancia.',
  esquema: z.object({
    busqueda: z.string().max(100).optional().describe('Parte del nombre del producto, SKU, marca, categoría o colección'),
    stock_minimo: z.number().int().min(0).optional(),
    stock_maximo: z.number().int().min(0).optional(),
    orden: z.enum(['menos_stock', 'mas_stock']).optional().describe('menos_stock si se omite'),
    limite,
  }),
  siguientes: [
    '¿Qué productos ya se agotaron?',
    '¿De qué producto tengo más piezas?',
    '¿Qué se ha vendido más este mes?',
  ],
  etiqueta: i => ['Inventario actual', i.busqueda && `"${i.busqueda}"`,
    i.stock_minimo !== undefined && `desde ${i.stock_minimo} pzas`,
    i.stock_maximo !== undefined && `hasta ${i.stock_maximo} pzas`].filter(Boolean).join(', '),
  ejecutar: async (i) => {
    const cond = ['p.activo = 1'];
    const params: unknown[] = [];
    if (i.busqueda?.trim()) {
      cond.push('(p.nombre LIKE ? OR p.sku LIKE ? OR m.nombre LIKE ? OR cat.nombre LIKE ? OR col.nombre LIKE ?)');
      params.push(...Array(5).fill(contiene(i.busqueda)));
    }
    if (i.stock_minimo !== undefined) { cond.push('p.stock >= ?'); params.push(i.stock_minimo); }
    if (i.stock_maximo !== undefined) { cond.push('p.stock <= ?'); params.push(i.stock_maximo); }
    const desde = `FROM productos p
      LEFT JOIN marcas m        ON m.id = p.marca_id
      LEFT JOIN categorias cat  ON cat.id = p.categoria_id
      LEFT JOIN colecciones col ON col.id = p.coleccion_id
      WHERE ${cond.join(' AND ')}`;
    const [[rows], [[t]]] = await Promise.all([
      pool.query<RowDataPacket[]>(
        `SELECT p.nombre, p.sku, m.nombre AS marca, cat.nombre AS categoria, p.stock, p.precio, p.precio_descuento
         ${desde} ORDER BY p.stock ${i.orden === 'mas_stock' ? 'DESC' : 'ASC'}, p.nombre ASC LIMIT ?`, [...params, i.limite ?? 10]),
      pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS productos, COALESCE(SUM(p.stock), 0) AS piezas ${desde}`, params),
    ]);
    return {
      productos: Number(t.productos),
      piezas: Number(t.piezas),
      filas: rows.map(r => ({
        nombre: r.nombre, sku: r.sku, marca: r.marca, categoria: r.categoria, stock: Number(r.stock),
        precio: pesos(r.precio), precio_descuento: Number(r.precio_descuento) ? pesos(r.precio_descuento) : null,
      })),
    };
  },
});

export const CONSULTAS = [resumenVentas, rankingVentas, cuentasPorCobrar, inventario] as unknown as Consulta[];
