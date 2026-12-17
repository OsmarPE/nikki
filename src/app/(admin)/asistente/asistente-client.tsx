'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Database, Quote, RefreshCw, SquarePen } from 'lucide-react';
import { MAX_CITA, MAX_MENSAJES, MAX_RESPUESTA, type EventoAsistente } from '@/lib/asistente-limites';
import { Compositor } from './compositor';
import { Inicio } from './inicio';
import { TextoAsistente } from './texto-asistente';

interface Turno {
  id: number;
  pregunta: string;
  cita?: string;
  respuesta: string;
  paso?: string;
  consultas: string[];
  sugerencias: string[];
  completo: boolean;
  detenido?: boolean;
}

const conCita = (t: Pick<Turno, 'pregunta' | 'cita'>) => (t.cita ? `Sobre "${t.cita}": ${t.pregunta}` : t.pregunta);

/** Lee la respuesta del servidor: un JSON por renglón. */
async function* leerEventos(r: Response): AsyncGenerator<EventoAsistente> {
  const lector = r.body!.pipeThrough(new TextDecoderStream()).getReader();
  let resto = '';
  for (;;) {
    const { value, done } = await lector.read();
    const renglones = (resto + (value ?? '')).split('\n');
    resto = done ? '' : renglones.pop()!;
    for (const x of renglones) if (x.trim()) yield JSON.parse(x);
    if (done) return;
  }
}

export default function AsistenteClient({ configurado, nombre }: { configurado: boolean; nombre: string }) {
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [texto, setTexto] = useState('');
  const [cita, setCita] = useState('');
  const [error, setError] = useState('');
  const [pensando, setPensando] = useState(false);
  const [leido, setLeido] = useState(-1); // último turno que ya se terminó de mostrar
  const [copiado, setCopiado] = useState(-1);
  const [cerradas, setCerradas] = useState(false);
  const [seleccion, setSeleccion] = useState<{ texto: string; x: number; y: number } | null>(null);
  const corte = useRef<AbortController | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  const contenido = useRef<HTMLDivElement>(null);
  const abajo = useRef(true);
  const hayChat = turnos.length > 0;

  useEffect(() => () => corte.current?.abort(), []);

  // Sigue el texto mientras se escribe, salvo que la persona haya subido a leer algo.
  useEffect(() => {
    const caja = lista.current, dentro = contenido.current;
    if (!caja || !dentro) return;
    const o = new ResizeObserver(() => { if (abajo.current) caja.scrollTop = caja.scrollHeight; });
    o.observe(dentro);
    o.observe(caja);
    return () => o.disconnect();
  }, [hayChat]);

  // Al seleccionar parte de una respuesta aparece "Responder".
  useEffect(() => {
    const revisar = () => {
      const s = document.getSelection();
      const elegido = s?.toString().replace(/\s+/g, ' ').trim();
      const dentro = (n: Node | null | undefined) => (n instanceof Element ? n : n?.parentElement)?.closest('[data-respuesta]');
      if (!s || !elegido || s.isCollapsed || !dentro(s.anchorNode) || !dentro(s.focusNode)) return setSeleccion(null);
      const r = s.getRangeAt(0).getBoundingClientRect();
      setSeleccion({ texto: elegido.slice(0, MAX_CITA), x: r.left + r.width / 2, y: r.top });
    };
    document.addEventListener('selectionchange', revisar);
    return () => document.removeEventListener('selectionchange', revisar);
  }, []);

  const alListo = useCallback((id: number) => setLeido(id), []);

  function nuevo() {
    corte.current?.abort();
    corte.current = null;
    setTurnos([]); setTexto(''); setCita(''); setError(''); setPensando(false); setLeido(-1);
  }

  async function copiar(t: Turno) {
    try {
      await navigator.clipboard.writeText(t.respuesta.replace(/\*\*/g, ''));
      setCopiado(t.id);
      setTimeout(() => setCopiado(v => (v === t.id ? -1 : v)), 1500);
    } catch { /* sin permiso para copiar */ }
  }

  /** `otraVez`: repite la última pregunta en lugar de agregar una. */
  async function enviar(escrito: string, otraVez?: Turno) {
    const pregunta = escrito.trim();
    if (!pregunta || pensando || !configurado) return;
    const previos = turnos;
    const antes = otraVez ? turnos.slice(0, -1) : turnos;
    const turno: Turno = {
      id: (previos.at(-1)?.id ?? 0) + 1, pregunta, cita: (otraVez ? otraVez.cita : cita) || undefined, respuesta: '', consultas: [], sugerencias: [], completo: false,
    };
    const cambiar = (c: Partial<Turno>) => {
      Object.assign(turno, c);
      setTurnos([...antes, { ...turno }]);
    };
    cambiar({});
    if (!otraVez) { setTexto(''); setCita(''); }
    setError(''); setCerradas(false); setPensando(true);
    abajo.current = true;

    const control = new AbortController();
    corte.current = control;
    let fallo = '';
    try {
      const mensajes = [
        ...antes.flatMap(t => [{ rol: 'user', texto: conCita(t) }, { rol: 'assistant', texto: t.respuesta.slice(0, MAX_RESPUESTA) }]),
        { rol: 'user', texto: conCita(turno) },
      ].slice(-MAX_MENSAJES);
      const r = await fetch('/api/asistente', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(mensajes), signal: control.signal,
      });
      for await (const e of leerEventos(r)) {
        if (e.tipo === 'paso') cambiar({ paso: e.texto });
        else if (e.tipo === 'texto') cambiar({ respuesta: turno.respuesta + e.texto });
        else if (e.tipo === 'borrar') cambiar({ respuesta: '' });
        else if (e.tipo === 'fin') cambiar({ completo: true, consultas: e.consultas, sugerencias: e.sugerencias });
        else fallo = e.texto;
      }
      if (!turno.completo) fallo ||= 'La respuesta se cortó. Intenta de nuevo.';
    } catch {
      fallo = 'No hubo respuesta. Revisa tu conexión e intenta de nuevo.';
    }
    if (corte.current !== control) return; // se abrió un chat nuevo mientras tanto
    setPensando(false);
    if (control.signal.aborted && turno.respuesta.trim()) return cambiar({ completo: true, detenido: true });
    if (turno.completo) return;
    setTurnos(previos);
    // La pregunta regresa al cuadro para reintentar sin volver a escribirla.
    if (!otraVez) { setTexto(pregunta); setCita(turno.cita ?? ''); }
    setError(control.signal.aborted ? '' : fallo);
  }

  const ultimo = turnos.at(-1);
  const hechas = new Set(turnos.map(t => t.pregunta));
  const compositor = {
    texto, onTexto: setTexto, onEnviar: (t: string) => enviar(t), onDetener: () => corte.current?.abort(), pensando, disabled: !configurado,
    cita, onQuitarCita: () => setCita(''),
  };
  const aviso = !configurado ? (
    <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      Falta activar el asistente: agrega la variable ANTHROPIC_API_KEY en el servidor y reinicia el sistema.
    </p>
  ) : error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null;

  // Ocupa toda el área bajo la barra superior (h-12), sin los márgenes de las demás pantallas.
  if (!ultimo) {
    return (
      <div className="asistente absolute inset-x-0 top-12 bottom-0 overflow-y-auto">
        <Inicio nombre={nombre} aviso={aviso} disabled={!configurado} onPreguntar={p => enviar(p)}><Compositor grande {...compositor} /></Inicio>
      </div>
    );
  }

  return (
    <div ref={panel} className="asistente absolute inset-x-0 top-12 bottom-0 flex flex-col bg-background">
      <header className="flex shrink-0 items-center gap-3 px-5 py-2.5">
        <h1 className="min-w-0 flex-1 truncate text-sm font-medium">{turnos[0].pregunta}</h1>
        <button type="button" onClick={nuevo}
          className="flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
          <SquarePen size={15} /> Nuevo chat
        </button>
      </header>

      <div ref={lista} className="min-h-0 flex-1 overflow-y-auto"
        onScroll={e => {
          const c = e.currentTarget;
          abajo.current = c.scrollHeight - c.scrollTop - c.clientHeight < 60;
          setSeleccion(null);
        }}>
        <div ref={contenido} className="mx-auto max-w-3xl space-y-9 px-5 pt-6 pb-10">
          {turnos.map(t => (
            <div key={t.id} className="space-y-7">
              <div className="asistente-entrada ml-auto w-fit max-w-[85%] space-y-1">
                {t.cita && <p className="truncate text-right text-xs text-muted-foreground">“{t.cita}”</p>}
                <p className="ml-auto w-fit rounded-xl bg-muted px-4 py-2.5 text-[15px] whitespace-pre-wrap [overflow-wrap:anywhere]">{t.pregunta}</p>
              </div>

              {!t.respuesta ? (
                <p role="status" className="flex items-center gap-3 text-[15px]">
                  <span className="size-4 shrink-0 animate-spin rounded-full border-2 border-dotted border-(--acento) [animation-duration:2.5s]" />
                  <span className="asistente-brillo">{t.paso ? `Revisando ${t.paso.charAt(0).toLowerCase()}${t.paso.slice(1)}…` : 'Pensando…'}</span>
                </p>
              ) : (
                <div>
                  <div data-respuesta>
                    <TextoAsistente key={t.id} texto={t.respuesta} completo={t.completo} onListo={() => alListo(t.id)} />
                  </div>
                  {leido >= t.id && (
                    <div className="asistente-entrada mt-3 flex items-start gap-1 text-xs text-muted-foreground">
                      <button type="button" aria-label="Copiar respuesta" title="Copiar" onClick={() => copiar(t)}
                        className="-ml-1.5 rounded-md p-1.5 hover:bg-muted hover:text-foreground">
                        {copiado === t.id ? <Check size={15} /> : <Copy size={15} />}
                      </button>
                      {t === ultimo && !pensando && (
                        <button type="button" aria-label="Volver a responder" title="Volver a responder" onClick={() => enviar(t.pregunta, t)}
                          className="rounded-md p-1.5 hover:bg-muted hover:text-foreground">
                          <RefreshCw size={15} />
                        </button>
                      )}
                      <span className="flex items-start gap-1.5 py-1.5 pl-1.5">
                        <Database size={13} className="mt-px shrink-0" />
                        {t.detenido ? 'Respuesta detenida antes de terminar' : t.consultas.join(' · ') || 'Sin consultar datos del sistema'}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="mx-auto w-full max-w-3xl shrink-0 px-5 pb-4">
        <Compositor {...compositor}
          sugerencias={pensando || cerradas || leido < ultimo.id ? [] : ultimo.sugerencias.filter(s => !hechas.has(s)).slice(0, 3)}
          onCerrarSugerencias={() => setCerradas(true)} />
        {aviso}
      </div>

      {seleccion && !pensando && (
        <button type="button" style={{ left: seleccion.x, top: seleccion.y }}
          onMouseDown={e => e.preventDefault()}
          onClick={() => {
            setCita(seleccion.texto);
            document.getSelection()?.removeAllRanges();
            panel.current?.querySelector('textarea')?.focus();
          }}
          className="fixed z-50 flex -translate-x-1/2 -translate-y-[calc(100%+8px)] items-center gap-1.5 rounded-full bg-(--acento) px-3.5 py-2 text-sm font-medium text-white dark:text-black">
          <Quote size={14} fill="currentColor" /> Responder
        </button>
      )}
    </div>
  );
}
