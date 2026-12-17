'use client';

import { useCallback, useSyncExternalStore } from 'react';
import {
  COLOR_INICIAL, COLOR_STORAGE_KEY, MODO_INICIAL, MODO_STORAGE_KEY, esOscuro, leerColor, leerModo,
  type ColorPanel, type Modo,
} from '@/lib/tema';

const EVENTO = 'nikki:tema';
const CONSULTA_OSCURO = '(prefers-color-scheme: dark)';

// Si el navegador bloquea localStorage, la elección dura hasta recargar.
const memoria: Record<string, string> = {};

function leer(clave: string): string | null {
  try { return localStorage.getItem(clave) ?? memoria[clave] ?? null; }
  catch { return memoria[clave] ?? null; }
}

function guardar(clave: string, valor: string) {
  memoria[clave] = valor;
  try { localStorage.setItem(clave, valor); } catch { /* queda en memoria */ }
  window.dispatchEvent(new Event(EVENTO));
}

// 'storage' avisa de los cambios hechos en otra pestaña.
function suscribir(avisar: () => void) {
  window.addEventListener(EVENTO, avisar);
  window.addEventListener('storage', avisar);
  return () => {
    window.removeEventListener(EVENTO, avisar);
    window.removeEventListener('storage', avisar);
  };
}

function suscribirDispositivo(avisar: () => void) {
  const consulta = window.matchMedia(CONSULTA_OSCURO);
  consulta.addEventListener('change', avisar);
  return () => consulta.removeEventListener('change', avisar);
}

export function useTema() {
  const modo = useSyncExternalStore(suscribir, () => leerModo(leer(MODO_STORAGE_KEY)), () => MODO_INICIAL);
  const color = useSyncExternalStore(suscribir, () => leerColor(leer(COLOR_STORAGE_KEY)), () => COLOR_INICIAL);
  const dispositivoOscuro = useSyncExternalStore(
    suscribirDispositivo, () => window.matchMedia(CONSULTA_OSCURO).matches, () => false,
  );

  const setModo = useCallback((m: Modo) => guardar(MODO_STORAGE_KEY, m), []);
  const setColor = useCallback((c: ColorPanel) => guardar(COLOR_STORAGE_KEY, c), []);

  return { modo, color, oscuro: esOscuro(modo, dispositivoOscuro), setModo, setColor };
}
