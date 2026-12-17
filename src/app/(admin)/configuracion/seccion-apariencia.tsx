'use client';

import { Check } from 'lucide-react';
import { PaginaAjustes, SeccionAjustes } from '@/components/ui-custom/seccion-ajustes';
import { useFontSize } from '@/hooks/use-font-size';
import { useTema } from '@/hooks/use-tema';
import { FONT_SIZE_OPTIONS } from '@/lib/font-size';
import { COLORES, MODOS, type Modo } from '@/lib/tema';
import { cn } from '@/lib/utils';

// Opción de un grupo. Son radios reales: se eligen también con las flechas del teclado.
function Opcion({ grupo, label, activa, onElegir, className, children }: {
  grupo: string;
  label: string;
  activa: boolean;
  onElegir: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={cn('relative cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-ring', className)}>
      <input type="radio" name={grupo} aria-label={label} checked={activa} onChange={onElegir} className="sr-only" />
      {children}
    </label>
  );
}

const marco = (activa: boolean) => cn(
  'rounded-xl border bg-card transition-shadow',
  activa ? 'border-primary ring-1 ring-primary' : 'border-border hover:border-muted-foreground/40',
);

// Dibujo de la pantalla en miniatura. Los colores son fijos: muestra cada modo tal
// como es, sin importar cuál esté puesto. Solo el botón usa el color elegido.
function Miniatura({ oscura, color, className }: { oscura: boolean; color: string; className?: string }) {
  const c = oscura
    ? { fondo: '#171717', menu: '#262626', linea: '#525252', boton: color === '#262626' ? '#e5e5e5' : color }
    : { fondo: '#ffffff', menu: '#f5f5f5', linea: '#d4d4d4', boton: color };
  return (
    <svg viewBox="0 0 160 76" aria-hidden className={cn('block h-full w-full', className)} preserveAspectRatio="xMidYMid slice">
      <rect width="160" height="76" fill={c.fondo} />
      <rect width="44" height="76" fill={c.menu} />
      {[14, 24, 34, 44].map((y, i) => <rect key={y} x="9" y={y} width={[26, 20, 24, 16][i]} height="3" rx="1.5" fill={c.linea} />)}
      <rect x="56" y="13" width="34" height="4" rx="2" fill={c.linea} />
      <rect x="126" y="11" width="24" height="9" rx="3" fill={c.boton} />
      {[32, 43, 54, 65].map((y, i) => <rect key={y} x="56" y={y} width={[94, 78, 86, 66][i]} height="3" rx="1.5" fill={c.linea} opacity=".7" />)}
    </svg>
  );
}

function MiniaturaModo({ modo, color }: { modo: Modo; color: string }) {
  if (modo !== 'auto') return <Miniatura oscura={modo === 'oscuro'} color={color} />;
  return (
    <>
      <Miniatura oscura={false} color={color} />
      <Miniatura oscura color={color} className="absolute inset-0 [clip-path:inset(0_0_0_50%)]" />
    </>
  );
}

export default function SeccionApariencia() {
  const { fontSize, setFontSize } = useFontSize();
  const { modo, color, setModo, setColor } = useTema();
  const muestra = COLORES.find(c => c.value === color)!.muestra;

  return (
    <PaginaAjustes titulo="Apariencia" descripcion="Personaliza cómo se ve el panel. Se guarda solo en este dispositivo.">
      <SeccionAjustes titulo="Tema" descripcion="Automático usa el modo claro u oscuro de tu dispositivo">
        <div role="radiogroup" aria-label="Tema" className="grid max-w-xl grid-cols-3 gap-3">
          {MODOS.map(m => {
            const activa = modo === m.value;
            return (
              <Opcion key={m.value} grupo="modo" label={m.label} activa={activa} onElegir={() => setModo(m.value)} className="rounded-xl">
                <div className={cn(marco(activa), 'p-1')}>
                  <div className="relative aspect-[2.1] overflow-hidden rounded-lg border border-border">
                    <MiniaturaModo modo={m.value} color={muestra} />
                    {activa && (
                      <span className="absolute bottom-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <Check size={12} />
                      </span>
                    )}
                  </div>
                </div>
                <span className={cn('mt-2 block text-sm', activa ? 'font-medium' : 'text-muted-foreground')}>{m.label}</span>
              </Opcion>
            );
          })}
        </div>
      </SeccionAjustes>

      <SeccionAjustes titulo="Color" descripcion="Cambia los botones, el texto principal y lo que está seleccionado">
        <div role="radiogroup" aria-label="Color" className="flex flex-wrap gap-x-5 gap-y-3">
          {COLORES.map(c => {
            const activa = color === c.value;
            return (
              <Opcion key={c.value} grupo="color" label={c.label} activa={activa} onElegir={() => setColor(c.value)} className="flex flex-col items-center rounded-lg">
                <span className={cn('rounded-full border-2 p-0.5', activa ? 'border-primary' : 'border-transparent')}>
                  <span
                    className="flex size-8 items-center justify-center rounded-full text-white ring-1 ring-foreground/15"
                    style={{ backgroundColor: c.muestra }}
                  >
                    {activa && <Check size={14} />}
                  </span>
                </span>
                <span className={cn('mt-1.5 text-xs', activa ? 'font-medium' : 'text-muted-foreground')}>{c.label}</span>
              </Opcion>
            );
          })}
        </div>
      </SeccionAjustes>

      <SeccionAjustes titulo="Tamaño de texto" descripcion="Ajusta el tamaño del texto en todo el panel">
        <div role="radiogroup" aria-label="Tamaño de texto" className="grid max-w-xl grid-cols-2 gap-3 sm:grid-cols-4">
          {FONT_SIZE_OPTIONS.map(opt => {
            const activa = fontSize === opt.value;
            return (
              <Opcion key={opt.value} grupo="texto" label={opt.label} activa={activa} onElegir={() => setFontSize(opt.value)} className="rounded-xl">
                <div className={cn(marco(activa), 'flex h-full flex-col justify-between gap-1 px-3 py-2.5')}>
                  {/* En px: la muestra no debe crecer con el tamaño que ya está puesto. */}
                  <span className="leading-none" style={{ fontSize: `${18 * opt.scale}px` }}>Aa</span>
                  <span className={cn('text-xs', activa ? 'font-medium' : 'text-muted-foreground')}>{opt.label}</span>
                </div>
              </Opcion>
            );
          })}
        </div>
      </SeccionAjustes>
    </PaginaAjustes>
  );
}
