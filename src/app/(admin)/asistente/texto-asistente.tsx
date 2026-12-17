import { Fragment, useEffect, useState } from 'react';
import { leerTexto, textoParcial, type Trozo } from '@/lib/asistente-texto';
import { lora } from './fuente';

// Cada palabra es un elemento: se anima una sola vez, al aparecer.
const Palabras = ({ texto }: { texto: string }) => texto.split(/(\s+)/).map((p, i) =>
  !p ? null : /^\s+$/.test(p) ? ' ' : <span key={i} className="asistente-palabra">{p}</span>);

const Renglon = ({ trozos }: { trozos: Trozo[] }) => trozos.map((t, i) =>
  t.negrita ? <strong key={i} className="font-semibold"><Palabras texto={t.texto} /></strong> : <Palabras key={i} texto={t.texto} />);

function Formato({ texto }: { texto: string }) {
  return leerTexto(texto).map((b, i) => {
    if (b.tipo === 'parrafo') {
      return <p key={i}>{b.renglones.map((r, j) => <Fragment key={j}>{j > 0 && <br />}<Renglon trozos={r} /></Fragment>)}</p>;
    }
    const Lista = b.tipo === 'lista' ? 'ul' : 'ol';
    return (
      <Lista key={i} className={`space-y-1 pl-5 marker:text-muted-foreground ${b.tipo === 'lista' ? 'list-disc' : 'list-decimal'}`}>
        {b.renglones.map((r, j) => <li key={j}><Renglon trozos={r} /></li>)}
      </Lista>
    );
  });
}

/**
 * La IA manda el texto a tirones; aquí se muestra a ritmo parejo, por palabras completas.
 * `onListo` avisa cuando ya se ve todo.
 */
export function TextoAsistente({ texto, completo, onListo }: { texto: string; completo: boolean; onListo: () => void }) {
  const [vistos, setVistos] = useState(0);
  const falta = texto.length - vistos;

  useEffect(() => {
    if (falta <= 0) return;
    const id = requestAnimationFrame(() => setVistos(v => v + Math.min(falta, Math.max(2, Math.ceil(falta / 24)))));
    return () => cancelAnimationFrame(id);
  }, [falta]);

  const listo = completo && falta <= 0;
  useEffect(() => { if (listo) onListo(); }, [listo, onListo]);

  const visible = listo ? texto : textoParcial(texto.slice(0, vistos).replace(/\S+$/, ''));
  return (
    <div className={`${lora.className} space-y-4 text-base leading-7 [overflow-wrap:anywhere]`}>
      <Formato texto={visible} />
    </div>
  );
}
