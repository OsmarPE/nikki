// La IA escribe párrafos, listas y **negritas**. Se convierte en datos, no en HTML: lo demás sale como texto.
export interface Trozo { texto: string; negrita: boolean }
export interface Bloque { tipo: 'parrafo' | 'lista' | 'numerada'; renglones: Trozo[][] }

const trozos = (linea: string): Trozo[] =>
  linea.split(/\*\*(.+?)\*\*/g).map((texto, i) => ({ texto, negrita: i % 2 === 1 })).filter(t => t.texto);

export function leerTexto(texto: string): Bloque[] {
  const bloques: Bloque[] = [];
  let abierto = null as Bloque | null;
  for (const linea of texto.split('\n').map(l => l.trim())) {
    if (!linea) {
      // Un renglón vacío separa párrafos, pero no parte una lista.
      if (abierto?.tipo === 'parrafo') abierto = null;
      continue;
    }
    const punto = /^(?:([-*•])|\d{1,2}[.)])\s+(.+)$/.exec(linea);
    const tipo = !punto ? 'parrafo' : punto[1] ? 'lista' : 'numerada';
    if (!abierto || abierto.tipo !== tipo) {
      abierto = { tipo, renglones: [] };
      bloques.push(abierto);
    }
    abierto.renglones.push(trozos(punto ? punto[2] : linea.replace(/^#{1,6}\s+/, '')));
  }
  return bloques;
}

/** Deja presentable un texto que todavía se está escribiendo: sin formato a medio abrir. */
export function textoParcial(texto: string): string {
  let t = texto.replace(/(?<!\*)\*$/, '');
  if ((t.match(/\*\*/g)?.length ?? 0) % 2) t = /\*\*\s*$/.test(t) ? t.replace(/\*\*\s*$/, '') : `${t}**`;
  return t.replace(/(^|\n)\s*(?:[-*•]|\d{1,2}[.)]?|#{1,6})?\s*$/, '');
}
