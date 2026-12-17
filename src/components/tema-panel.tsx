'use client';

import { useLayoutEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useTema } from '@/hooks/use-tema';
import { COLOR_INICIAL, RUTAS_SIN_TEMA } from '@/lib/tema';

// Mantiene el tema al navegar y lo quita en las pantallas que no lo usan (RUTAS_SIN_TEMA).
// Va en el layout raíz, no en el del panel, para que la pantalla de error también lo
// conserve; y en <html> para que lo tomen los menús y ventanas, que se dibujan fuera.
export function TemaPanel() {
  const pathname = usePathname();
  const { color, oscuro } = useTema();
  const conTema = !RUTAS_SIN_TEMA.some(r => pathname.startsWith(r));

  useLayoutEffect(() => {
    const html = document.documentElement;
    html.classList.toggle('dark', conTema && oscuro);
    if (!conTema || color === COLOR_INICIAL) delete html.dataset.color;
    else html.dataset.color = color;
  }, [conTema, color, oscuro]);

  return null;
}
