'use client';

import { useState, type ReactNode } from 'react';
import { ArrowRight, ArrowUp, CornerDownRight, Square, X } from 'lucide-react';
import { MAX_CITA, MAX_PREGUNTA } from '@/lib/asistente-limites';
import { cn } from '@/lib/utils';

interface Props {
  texto: string;
  onTexto: (t: string) => void;
  onEnviar: (t: string) => void;
  onDetener: () => void;
  pensando: boolean;
  disabled?: boolean;
  grande?: boolean;
  cita?: string;
  onQuitarCita?: () => void;
  /** Preguntas para seguir: se eligen con clic o con ↑ ↓ y Enter mientras el cuadro está vacío. */
  sugerencias?: string[];
  onCerrarSugerencias?: () => void;
}

const Tecla = ({ children }: { children: ReactNode }) =>
  <kbd className="rounded bg-muted px-1.5 py-0.5 font-sans text-[10px]">{children}</kbd>;

export function Compositor({
  texto, onTexto, onEnviar, onDetener, pensando, disabled, grande, cita, onQuitarCita, sugerencias = [], onCerrarSugerencias,
}: Props) {
  const [elegida, setElegida] = useState(-1);
  const abiertas = sugerencias.length > 0 && !texto && !cita;
  const actual = abiertas && elegida < sugerencias.length ? elegida : -1;

  function elegir(pregunta: string) {
    setElegida(-1);
    onEnviar(pregunta);
  }

  function tecla(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing) return;
    if (abiertas && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const n = sugerencias.length;
      setElegida(e.key === 'ArrowDown' ? (actual + 1) % n : actual <= 0 ? n - 1 : actual - 1);
    } else if (abiertas && e.key === 'Escape') {
      setElegida(-1);
      onCerrarSugerencias?.();
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      elegir(actual >= 0 ? sugerencias[actual] : texto);
    }
  }

  return (
    <div className="space-y-2.5">
      {abiertas && (
        <div className="asistente-entrada">
          <div className="hidden items-center gap-3 px-3 pt-1 pb-1.5 text-[11px] text-muted-foreground md:flex">
            <span><Tecla>↑</Tecla> <Tecla>↓</Tecla> para moverte</span>
            <span><Tecla>↵</Tecla> para elegir</span>
            <button type="button" className="ml-auto hover:text-foreground" onClick={onCerrarSugerencias}><Tecla>esc</Tecla> para cerrar</button>
          </div>
          {sugerencias.map((s, i) => (
            <button key={s} type="button" onClick={() => elegir(s)} onMouseEnter={() => setElegida(i)}
              className={cn('flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left text-sm font-medium transition-[background-color,padding]', i === actual && 'bg-muted pl-5')}>
              <ArrowRight size={15} className="shrink-0 text-(--acento)" /> {s}
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={e => { e.preventDefault(); elegir(texto); }}
        className={cn(
          'rounded-3xl border bg-card p-1.5 transition-colors',
          grande ? 'focus-within:border-(--acento)' : 'focus-within:border-muted-foreground/50',
        )}
      >
        {cita && (
          <div className="asistente-entrada flex items-center gap-2.5 rounded-2xl bg-(--acento)/10 px-3 py-2 text-sm text-(--acento)">
            <CornerDownRight size={15} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{cita}</span>
            <button type="button" aria-label="Quitar la cita" onClick={onQuitarCita}><X size={15} /></button>
          </div>
        )}
        <textarea
          aria-label="Tu pregunta" autoFocus={!disabled} rows={grande ? 3 : 1} value={texto} disabled={disabled}
          placeholder={grande ? 'Pregunta sobre ventas, cobros, apartados o inventario…' : 'Pregunta lo que quieras'}
          maxLength={MAX_PREGUNTA - MAX_CITA - 20}
          onChange={e => { setElegida(-1); onTexto(e.target.value); }} onKeyDown={tecla}
          className="field-sizing-content max-h-44 w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-base outline-none placeholder:text-muted-foreground md:text-[15px]"
        />
        <div className="flex items-center justify-between gap-3 pl-3">
          <span className="text-xs text-muted-foreground">Solo consulta, no cambia nada</span>
          {pensando ? (
            <button type="button" aria-label="Detener" onClick={onDetener}
              className="grid size-9 place-items-center rounded-full bg-foreground text-background">
              <Square size={13} fill="currentColor" />
            </button>
          ) : (
            <button type="submit" aria-label="Enviar" disabled={disabled || (!texto.trim() && actual < 0)}
              className="grid size-9 place-items-center rounded-full bg-(--acento) text-white transition-opacity disabled:opacity-35 dark:text-black">
              <ArrowUp size={18} />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
