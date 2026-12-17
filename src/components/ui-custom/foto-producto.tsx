'use client';

import { useState } from 'react';

/** Foto de producto. Si no hay o no carga (archivo perdido), muestra `respaldo` en su lugar. */
export function FotoProducto({ src, alt, className, respaldo }: {
  src: string | null | undefined;
  alt: string;
  className?: string;
  respaldo: React.ReactNode;
}) {
  const [rota, setRota] = useState<string | null>(null);
  if (!src || rota === src) return respaldo;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      // La imagen viene en el HTML del servidor: puede fallar antes de que React escuche onError.
      ref={el => { if (el?.complete && el.naturalWidth === 0) setRota(src); }}
      src={src}
      alt={alt}
      onError={() => setRota(src)}
      className={className}
    />
  );
}
