import { z } from 'zod';
import { getSession } from '@/lib/auth';
import { contarPregunta, limiteDiario } from '@/lib/asistente-uso';
import { ErrorIA, iaConfigurada, responder } from '@/lib/asistente-ia';
import { MAX_MENSAJES, MAX_PREGUNTA, MAX_RESPUESTA, type EventoAsistente } from '@/lib/asistente-limites';

const Conversacion = z.array(z.object({
  rol: z.enum(['user', 'assistant']),
  texto: z.string().trim().min(1).max(MAX_RESPUESTA),
})).min(1).max(MAX_MENSAJES)
  // Alternados, empezando y terminando con la persona.
  .refine(ms => ms.length % 2 === 1 && ms.every((m, i) => m.rol === (i % 2 ? 'assistant' : 'user')))
  .refine(ms => ms.every(m => m.rol === 'assistant' || m.texto.length <= MAX_PREGUNTA));

const error = (status: number, texto: string) =>
  Response.json({ tipo: 'error', texto } satisfies EventoAsistente, { status });

/** Solo admin y solo lectura. La conversación vive en el navegador: no se guarda en la base. */
export async function POST(request: Request) {
  const session = await getSession();
  if (session?.rol !== 'admin') return error(403, 'Solo un administrador puede usar el asistente.');
  const datos = Conversacion.safeParse(await request.json().catch(() => null));
  if (!datos.success) return error(400, `Escribe una pregunta de hasta ${MAX_PREGUNTA} caracteres.`);
  if (!iaConfigurada()) return error(503, 'Falta configurar el asistente: agrega ANTHROPIC_API_KEY en el servidor.');

  try {
    if (!await contarPregunta()) {
      return error(429, `Se llegó al límite de ${limiteDiario()} preguntas de hoy. Mañana se reinicia.`);
    }
  } catch (e) {
    console.error('Asistente: no se pudo contar la pregunta:', e);
    return error(503, 'El asistente no está disponible. Si es la primera vez que se usa, falta correr pnpm db:schema.');
  }

  // Si la persona detiene la respuesta o cierra la página, también se corta la llamada a la IA.
  const corte = new AbortController();
  request.signal.addEventListener('abort', () => corte.abort());
  const salida = new TextEncoder();
  const cuerpo = new ReadableStream<Uint8Array>({
    async start(canal) {
      const emitir = (e: EventoAsistente) => {
        if (!corte.signal.aborted) canal.enqueue(salida.encode(`${JSON.stringify(e)}\n`));
      };
      try {
        await responder(datos.data, emitir, corte.signal);
      } catch (e) {
        if (!corte.signal.aborted) {
          if (!(e instanceof ErrorIA)) console.error(e);
          emitir({ tipo: 'error', texto: e instanceof ErrorIA ? e.message : 'El asistente no está disponible. Intenta más tarde.' });
        }
      }
      try { canal.close(); } catch { /* ya lo cerró el navegador */ }
    },
    cancel() { corte.abort(); },
  });
  return new Response(cuerpo, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      // Que ningún proxy junte la respuesta para mandarla toda al final.
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
