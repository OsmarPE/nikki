import { describe, expect, it } from 'vitest';
import { leerTexto, textoParcial } from '@/lib/asistente-texto';

const simple = (t: string) => leerTexto(t).map(b => [b.tipo, b.renglones.map(r => r.map(x => (x.negrita ? `<${x.texto}>` : x.texto)).join(''))]);

describe('texto del asistente', () => {
  it('separa párrafos, listas y negritas', () => {
    expect(simple('Vendieron **$1,500** ayer.\n\nLo que salió:\n- **Bolsa**: 2\n\n- Cartera: 1\n\n¿Algo más?')).toEqual([
      ['parrafo', ['Vendieron <$1,500> ayer.']], ['parrafo', ['Lo que salió:']],
      ['lista', ['<Bolsa>: 2', 'Cartera: 1']], ['parrafo', ['¿Algo más?']],
    ]);
    expect(simple('1. Ana\n2. Bety')).toEqual([['numerada', ['Ana', 'Bety']]]);
  });
  it('lo que no es formato se queda como texto', () => {
    expect(simple('-$50 de diferencia')).toEqual([['parrafo', ['-$50 de diferencia']]]);
    expect(simple('2 ** 3 <b>x</b>')).toEqual([['parrafo', ['2 ** 3 <b>x</b>']]]);
  });
  it('a medio escribir no enseña asteriscos ni guiones sueltos', () => {
    const completo = 'Fueron **$1,500** ayer.\n\n- **Bolsa**: 2\n- Cartera: 1';
    for (let i = 1; i <= completo.length; i++) {
      const visto = JSON.stringify(simple(textoParcial(completo.slice(0, i))));
      expect(visto).not.toMatch(/\*|"-"/);
    }
    expect(textoParcial('Fueron **$1,')).toBe('Fueron **$1,**');
  });
});
