import type { ReactNode } from 'react';
import { Package, Sparkles, TrendingUp, Wallet, Banknote } from 'lucide-react';
import { lora } from './fuente';

const IDEAS = [
  { icono: TrendingUp, titulo: 'Comparar la semana', pregunta: '¿Cuánto vendimos esta semana comparado con la pasada?' },
  { icono: Wallet,     titulo: 'Quién debe más',     pregunta: '¿Qué clientas deben más y desde cuándo no abonan?' },
  { icono: Package,    titulo: 'Qué se agota',       pregunta: '¿Qué productos se están agotando?' },
  { icono: Banknote,   titulo: 'Efectivo de hoy',    pregunta: '¿Cuánto se cobró hoy en efectivo?' },
];

/** Ondas de color del fondo. Parten de --acento, así que cambian con el color del panel. */
function Ondas() {
  const tono = (pct: number, con: string) => `color-mix(in oklab, var(--acento) ${pct}%, ${con})`;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[46%] min-h-64 overflow-hidden [mask-image:linear-gradient(black_45%,transparent)] dark:opacity-45">
      <svg viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice" className="asistente-ondas size-full">
        <defs>
          <linearGradient id="onda-a" x1="0" x2="1" y2=".4">
            <stop offset="0" stopColor="#fbe3b4" /><stop offset=".5" stopColor={tono(35, '#ffd9ec')} /><stop offset="1" stopColor={tono(85, '#7f7cf2')} />
          </linearGradient>
          <linearGradient id="onda-b" x1="0" x2="1" y1="1" y2="0">
            <stop offset="0" stopColor={tono(60, 'white')} /><stop offset=".55" stopColor="#ffe2ad" /><stop offset="1" stopColor={tono(50, '#ffc4dc')} />
          </linearGradient>
          <linearGradient id="onda-c" x1="0" x2="1">
            <stop offset="0" stopColor={tono(70, '#8f9bff')} /><stop offset="1" stopColor={tono(25, 'white')} />
          </linearGradient>
          <filter id="onda-suave" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="9" /></filter>
        </defs>
        <rect width="1200" height="400" fill="url(#onda-a)" />
        <g filter="url(#onda-suave)">
          <path d="M-40 190C160 60 300 250 480 150S760-60 1000-40L700 420H-40Z" fill="url(#onda-c)" opacity=".75" />
          <path d="M-40 300C140 170 290 160 470 230S800 250 1010-40h90C960 250 840 420 600 420H-40Z" fill="url(#onda-b)" />
          <path d="M620 420C820 330 900 130 1240 70V420Z" fill="url(#onda-c)" opacity=".8" />
        </g>
      </svg>
      <div className="absolute inset-0 bg-[radial-gradient(white_0.6px,transparent_1px)] bg-size-[4px_4px] opacity-40 dark:opacity-10" />
    </div>
  );
}

export function Inicio({ nombre, aviso, disabled, onPreguntar, children }: {
  nombre: string; aviso: ReactNode; disabled: boolean; onPreguntar: (p: string) => void; children: ReactNode;
}) {
  return (
    <div className="relative flex min-h-full flex-col bg-background">
      <Ondas />
      <div className="relative mx-auto w-full max-w-2xl flex-1 px-5 pt-[max(3rem,13svh)] pb-8">
        <Sparkles size={26} strokeWidth={1.5} className="mb-4" />
        <h1 className={`${lora.className} mb-7 text-3xl tracking-tight text-balance`}>¿Qué quieres saber hoy, {nombre}?</h1>
        {children}
        {aviso}
        <p className="mt-8 mb-3 text-xs tracking-wide text-muted-foreground">Ideas para empezar</p>
        <div className="flex flex-wrap gap-2">
          {IDEAS.map(({ icono: Icono, titulo, pregunta }) => (
            <button key={titulo} type="button" title={pregunta} disabled={disabled} onClick={() => onPreguntar(pregunta)}
              className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-50">
              <Icono size={15} className="text-(--acento)" /> {titulo}
            </button>
          ))}
        </div>
      </div>
      <p className="relative mx-auto max-w-2xl px-5 pb-5 text-center text-xs text-muted-foreground">
        Puede equivocarse: confirma los datos importantes en su pantalla. Los nombres de clientas y las cifras consultadas
        se envían a Anthropic para responder; teléfonos y correos no.
      </p>
    </div>
  );
}
