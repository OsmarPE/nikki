import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import pool from '@/lib/db';
import { todayLocal } from '@/lib/utils';
import { cancelarVenta, getDashboardByRange } from '@/actions/ventas';
import { POST } from '@/app/api/asistente/route';
import type { EventoAsistente } from '@/lib/asistente-limites';
import { CONSULTAS, cuentasPorCobrar, inventario, rankingVentas, resumenVentas } from '@/lib/asistente-consultas';
import {
  abonar, abrir, apartado, contado, crearCliente, crearPersona, crearProducto, cuantas, entrarComo, filas, vaciar, ventaOk, type Persona,
} from '../apoyo/datos';

// Se sustituye la API (nunca se llama a la real): cada respuesta de la lista es una vuelta del modelo.
const api = vi.hoisted(() => ({ respuestas: [] as unknown[], peticiones: [] as { messages: { role: string; content: unknown }[] }[] }));
vi.stubGlobal('fetch', async (_url: unknown, init: { body: string }) => {
  api.peticiones.push(JSON.parse(init.body));
  const r = api.respuestas.shift();
  if (typeof r === 'number') return Response.json({ type: 'error', error: { type: 'x', message: 'x' } }, { status: r });
  return new Response(comoStream(r as Mensaje), { headers: { 'content-type': 'text/event-stream' } });
});
type Mensaje = { stop_reason: string; content: { type: string; text?: string; input?: object }[] };
/** El mismo mensaje como lo manda la API al transmitir: por pedazos. */
function comoStream(m: Mensaje): string {
  const eventos: { type: string; [k: string]: unknown }[] = [{ type: 'message_start', message: { ...m, content: [], stop_reason: null } }];
  m.content.forEach((b, index) => {
    const texto = b.type === 'text';
    eventos.push({ type: 'content_block_start', index, content_block: texto ? { ...b, text: '' } : { ...b, input: {} } });
    const deltas = texto
      ? b.text!.match(/[^]{1,7}/g)!.map(text => ({ type: 'text_delta', text }))
      : [{ type: 'input_json_delta', partial_json: JSON.stringify(b.input) }];
    eventos.push(...deltas.map(delta => ({ type: 'content_block_delta', index, delta })), { type: 'content_block_stop', index });
  });
  eventos.push({ type: 'message_delta', delta: { stop_reason: m.stop_reason, stop_sequence: null }, usage: { output_tokens: 1 } }, { type: 'message_stop' });
  return eventos.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
}
async function eventos(mensajes: unknown): Promise<EventoAsistente[]> {
  const r = await POST(new Request('http://x/api/asistente', { method: 'POST', body: JSON.stringify(mensajes) }));
  return (await r.text()).trim().split('\n').map(l => JSON.parse(l));
}
/** Lo que termina viendo la persona. */
async function preguntarAsistente(mensajes: unknown) {
  let texto = '';
  for (const e of await eventos(mensajes)) {
    if (e.tipo === 'texto') texto += e.texto;
    if (e.tipo === 'borrar') texto = '';
    if (e.tipo === 'error') return { error: e.texto };
    if (e.tipo === 'fin') return { texto, consultas: e.consultas };
  }
  throw new Error('terminó sin fin ni error');
}
const mensaje = (stop_reason: string, content: unknown[]) => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason, stop_sequence: null, content,
  usage: { input_tokens: 1, output_tokens: 1 },
});
const usar = (name: string, input: object) => mensaje('tool_use', [{ type: 'tool_use', id: 'toolu_1', name, input }]);
const decir = (text: string) => mensaje('end_turn', [{ type: 'text', text }]);
const pregunta = (texto = '¿Cuánto vendimos?') => [{ rol: 'user' as const, texto }];

const hoy = todayLocal();
const rango = { desde: hoy, hasta: hoy };
let admin: Persona, vendedor: Persona, ana: number;

beforeAll(async () => {
  await vaciar();
  admin = await crearPersona('Admin', 'admin');
  vendedor = await crearPersona('Vende', 'vendedor', { ventas: ['ver', 'crear'], inventario: ['ver'] });
  await entrarComo(admin);
  const caja = await abrir();
  const blusa = await crearProducto({ precio: 100, stock: 10, nombre: 'Blusa' });
  const falda = await crearProducto({ precio: 250, stock: 3, nombre: 'Falda 50%' });
  await crearProducto({ precio: 80, stock: 0, nombre: 'Descontinuado', activo: 0 });
  ana = await crearCliente('Ana Núñez');
  await pool.query('UPDATE clientes SET telefono = ?, email = ? WHERE id = ?', ['5512345678', 'ana@correo.com', ana]);
  const bety = await crearCliente('Bety');

  await ventaOk(contado(caja, [{ producto_id: blusa, cantidad: 2 }], 200, { metodo_pago: 'tarjeta' }));
  const nota = await ventaOk(apartado(caja, ana, [{ producto_id: falda, cantidad: 1 }], 250, 50));
  await abonar(caja, nota, 30, { metodo_pago: 'transferencia' });
  await ventaOk(apartado(caja, ana, [{ producto_id: blusa, cantidad: 1 }], 100));
  // Cancelada con anticipo: no es venta ni deuda, pero sus $40 sí se cobraron.
  const cancelada = await ventaOk(apartado(caja, bety, [{ producto_id: blusa, cantidad: 1 }], 100, 40));
  expect((await cancelarVenta(cancelada, 'No la quiso')).error).toBeUndefined();
});

beforeEach(async () => {
  await entrarComo(admin);
  await pool.query('DELETE FROM asistente_uso');
  api.respuestas = [];
  api.peticiones = [];
  vi.stubEnv('ANTHROPIC_API_KEY', 'clave-de-prueba');
  vi.stubEnv('ASISTENTE_LIMITE_DIARIO', '');
});

describe('consultas del asistente', () => {
  it('el resumen cuadra con el Dashboard', async () => {
    const r = await resumenVentas.ejecutar(rango) as Record<string, unknown>;
    expect(r).toMatchObject({
      ventas: 3, piezas: 4, vendido: 550, cobrado: 320,
      contado: { notas: 1, vendido: 200 }, apartados: { notas: 2, vendido: 350, abonado_hasta_hoy: 80, falta_por_pagar_hoy: 270 },
      cobrado_por_metodo: { tarjeta: 200, efectivo: 90, transferencia: 30 },
    });
    expect(r.cobrado).toBe((await getDashboardByRange(hoy, hoy))!.total_ingresos);
  });

  it('un periodo al revés o larguísimo se rechaza', async () => {
    await expect(resumenVentas.ejecutar({ desde: '2026-02-02', hasta: '2026-02-01' })).rejects.toThrow(/anterior/);
    await expect(resumenVentas.ejecutar({ desde: '2000-01-01', hasta: '2026-02-01' })).rejects.toThrow(/días/);
    expect(resumenVentas.esquema.safeParse({ desde: '2026-02-31', hasta: "1' OR 1" }).success).toBe(false);
  });

  it('el ranking funciona por cada agrupación y no cuenta canceladas', async () => {
    expect(await rankingVentas.ejecutar({ ...rango, por: 'producto', ordenar_por: 'piezas' })).toMatchObject({
      filas: [{ nombre: 'Blusa', notas: 2, piezas: 3, importe: 300 }, { nombre: 'Falda 50%', notas: 1, piezas: 1, importe: 250 }],
    });
    expect(await rankingVentas.ejecutar({ ...rango, por: 'cliente' })).toMatchObject({
      filas: [{ nombre: 'Ana Núñez', notas: 2, piezas: 2, importe: 350 }, { nombre: 'Sin clienta registrada', importe: 200 }],
    });
    for (const por of ['marca', 'categoria', 'coleccion', 'vendedor'] as const) {
      expect(await rankingVentas.ejecutar({ ...rango, por, sentido: 'menos' })).toMatchObject({ filas: [{ piezas: 4, importe: 550 }] });
    }
  });

  it('cuentas por cobrar suma las notas de cada clienta y busca sin acentos', async () => {
    const esperado = { saldo_total: 270, clientas: 1, notas: 2, filas: [{ clienta: 'Ana Núñez', notas: 2, saldo: 270, dias_sin_abonar: 0 }] };
    expect(await cuentasPorCobrar.ejecutar({})).toEqual(esperado);
    expect(await cuentasPorCobrar.ejecutar({ clienta: 'nunez' })).toEqual(esperado);
    expect(await cuentasPorCobrar.ejecutar({ min_dias_sin_abonar: 5 })).toMatchObject({ saldo_total: 0, filas: [] });
  });

  it('inventario filtra, no muestra inactivos y toma % como texto', async () => {
    expect(await inventario.ejecutar({})).toMatchObject({ productos: 2, piezas: 9, filas: [{ nombre: 'Falda 50%', stock: 2 }, { nombre: 'Blusa', stock: 7 }] });
    expect(await inventario.ejecutar({ busqueda: '%' })).toMatchObject({ productos: 1 });
    expect(await inventario.ejecutar({ stock_maximo: 0 })).toMatchObject({ productos: 0, piezas: 0 });
    // Los totales son de todo lo que cumple, no solo de las filas devueltas.
    expect(await inventario.ejecutar({ limite: 1 })).toMatchObject({ productos: 2, filas: [{}] });
  });

  it('nadie más que un admin consulta, y nunca salen teléfonos ni correos', async () => {
    const entradas: Record<string, Record<string, unknown>> = { resumen_ventas: rango, ranking_ventas: { ...rango, por: 'cliente' } };
    for (const c of CONSULTAS) {
      const entrada = entradas[c.nombre] ?? {};
      await entrarComo(admin);
      expect(JSON.stringify(await c.ejecutar(entrada))).not.toMatch(/5512345678|correo\.com/);
      for (const p of [vendedor, null]) {
        await entrarComo(p);
        await expect(c.ejecutar(entrada)).rejects.toThrow('Sin permiso');
      }
    }
  });
});

describe('preguntar al asistente', () => {
  it('la IA consulta, recibe los datos reales y la respuesta dice qué se consultó', async () => {
    api.respuestas = [usar('resumen_ventas', rango), decir('Vendieron **$550.00** hoy.')];
    const r = await preguntarAsistente(pregunta());
    expect(r).toEqual({ texto: 'Vendieron **$550.00** hoy.', consultas: [expect.stringMatching(/^Ventas y cobros: \d\d\/\d\d\/\d{4}$/)] });
    expect(JSON.stringify(api.peticiones[1].messages.at(-1))).toContain('\\"vendido\\":550');
  });

  it('la respuesta llega por pedazos y lo escrito antes de consultar se borra', async () => {
    const consulta = { type: 'tool_use', id: 'toolu_1', name: 'consultar_inventario', input: { stock_maximo: 5 } };
    api.respuestas = [mensaje('tool_use', [{ type: 'text', text: 'Déjame ver.' }, consulta]), decir('Queda poco de la falda.')];
    const es = await eventos(pregunta());
    expect(es.filter(e => e.tipo === 'texto').length).toBeGreaterThan(3);
    const tipos = es.map(e => e.tipo).filter((t, i, a) => t !== a[i - 1]);
    expect(tipos).toEqual(['texto', 'borrar', 'paso', 'texto', 'fin']);
    expect(es.at(-1)).toMatchObject({ consultas: ['Inventario actual, hasta 5 pzas'], sugerencias: inventario.siguientes });
  });

  it('un error de la base no le llega al proveedor', async () => {
    api.respuestas = [usar('consultar_inventario', {}), decir('No pude leer esos datos.')];
    const espia = vi.spyOn(console, 'error').mockImplementation(() => {});
    const falla = vi.spyOn(inventario, 'ejecutar').mockRejectedValue(new Error("Access denied for user 'root'"));
    const r = await preguntarAsistente(pregunta());
    falla.mockRestore(); espia.mockRestore();
    expect(r).toEqual({ texto: 'No pude leer esos datos.', consultas: [] });
    expect(JSON.stringify(api.peticiones)).not.toContain('Access denied');
  });

  it('solo admin, sin gastar nada', async () => {
    for (const p of [vendedor, null]) {
      await entrarComo(p);
      expect(await preguntarAsistente(pregunta())).toEqual({ error: expect.stringMatching(/administrador/) });
    }
    expect(api.peticiones).toHaveLength(0);
    expect(await cuantas('asistente_uso')).toBe(0);
  });

  it('rechaza conversaciones mal formadas', async () => {
    const malas = [[], pregunta('  '), pregunta('a'.repeat(1001)), [...pregunta(), ...pregunta()], [{ rol: 'assistant' as const, texto: 'x' }]];
    for (const m of malas) expect(await preguntarAsistente(m)).toHaveProperty('error');
    expect(api.peticiones).toHaveLength(0);
  });

  it('respeta el tope diario', async () => {
    vi.stubEnv('ASISTENTE_LIMITE_DIARIO', '1');
    api.respuestas = [decir('Hola')];
    expect(await preguntarAsistente(pregunta())).toHaveProperty('texto', 'Hola');
    expect(await preguntarAsistente(pregunta())).toEqual({ error: expect.stringMatching(/límite de 1/) });
    expect(api.peticiones).toHaveLength(1);
    const [uso] = await filas(`SELECT DATE_FORMAT(dia, '%Y-%m-%d') AS dia FROM asistente_uso`);
    expect(uso.dia).toBe(hoy);
  });

  it('sin clave, con clave mala o si la IA no termina, avisa con un mensaje claro', async () => {
    const espia = vi.spyOn(console, 'error').mockImplementation(() => {});
    api.respuestas = [401];
    expect(await preguntarAsistente(pregunta())).toEqual({ error: expect.stringMatching(/clave/) });
    api.respuestas = [mensaje('refusal', [])];
    expect(await preguntarAsistente(pregunta())).toEqual({ error: expect.stringMatching(/no puede responder/) });
    api.respuestas = Array.from({ length: 10 }, () => usar('consultar_inventario', {}));
    expect(await preguntarAsistente(pregunta())).toEqual({ error: expect.stringMatching(/más concreta/) });
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    expect(await preguntarAsistente(pregunta())).toEqual({ error: expect.stringMatching(/ANTHROPIC_API_KEY/) });
    espia.mockRestore();
  });
});
