import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

/**
 * Filtros que viven en la URL y se resuelven en el servidor. `filtros` cambia al instante (lo que ve
 * quien escribe) y la URL se actualiza después, sin agregar entradas al historial.
 */
export function useFiltrosUrl<T extends { pagina: number }>(actuales: T, aUrl: (f: T) => string) {
  const router = useRouter();
  const [cargando, startTransition] = useTransition();
  const url = aUrl(actuales);
  const [filtros, setFiltros] = useState(actuales);
  const [recibida, setRecibida] = useState(url);
  const [enviada, setEnviada] = useState(url);
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Al salir de la página: un cambio pendiente no debe regresar a nadie a la lista.
  useEffect(() => () => clearTimeout(espera.current), []);

  // La URL cambió por fuera (p. ej. clic en "Ventas" en el menú): manda la URL.
  if (!cargando && url !== recibida) {
    setRecibida(url);
    if (url !== enviada) { setEnviada(url); setFiltros(actuales); }
  }

  /** Cambiar cualquier filtro regresa a la primera página. `ms`: pausa para no consultar en cada tecla. */
  function cambiar(cambio: Partial<T>, ms = 0) {
    const nuevos = { ...filtros, pagina: 0, ...cambio };
    setFiltros(nuevos);
    clearTimeout(espera.current);
    const ir = () => {
      const destino = aUrl(nuevos);
      setEnviada(destino);
      startTransition(() => router.replace(destino, { scroll: false }));
    };
    if (ms > 0) espera.current = setTimeout(ir, ms); else ir();
  }

  return { filtros, cambiar, cargando };
}
