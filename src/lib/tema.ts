// Apariencia del panel: modo (claro / oscuro / automático) y color principal.
// Se guarda en cada dispositivo, igual que el tamaño de texto. Los colores de cada
// opción están en globals.css (`.dark` y `[data-color]`).

export type Modo = 'claro' | 'oscuro' | 'auto';
export type ColorPanel = 'negro' | 'rosa' | 'azul' | 'morado' | 'verde';

export const MODO_STORAGE_KEY = 'nikki:modo';
export const COLOR_STORAGE_KEY = 'nikki:color';
export const MODO_INICIAL: Modo = 'claro';
export const COLOR_INICIAL: ColorPanel = 'negro';

export const MODOS: { value: Modo; label: string }[] = [
  { value: 'claro',  label: 'Claro' },
  { value: 'oscuro', label: 'Oscuro' },
  { value: 'auto',   label: 'Automático' },
];

// `muestra`: color del círculo. El rosa es el del botón del login.
export const COLORES: { value: ColorPanel; label: string; muestra: string }[] = [
  { value: 'negro',  label: 'Negro',      muestra: '#262626' },
  { value: 'rosa',   label: 'Rosa Nikky', muestra: '#92678e' },
  { value: 'azul',   label: 'Azul',       muestra: '#2563eb' },
  { value: 'morado', label: 'Morado',     muestra: '#6d3fd4' },
  { value: 'verde',  label: 'Verde',      muestra: '#0f7a4f' },
];

export function leerModo(valor: string | null): Modo {
  return MODOS.find(m => m.value === valor)?.value ?? MODO_INICIAL;
}

export function leerColor(valor: string | null): ColorPanel {
  return COLORES.find(c => c.value === valor)?.value ?? COLOR_INICIAL;
}

export function esOscuro(modo: Modo, dispositivoOscuro: boolean): boolean {
  return modo === 'oscuro' || (modo === 'auto' && dispositivoOscuro);
}

// Pantallas con los colores propios de la marca: el tema no las toca.
export const RUTAS_SIN_TEMA = ['/login', '/nota/', '/sin-acceso'];

// Va en el <head> y corre antes de pintar, para que no se vea un destello en blanco.
// Al navegar dentro de la app lo aplica `TemaPanel`.
export const TEMA_INIT_SCRIPT = `(function(){try{if(${JSON.stringify(RUTAS_SIN_TEMA)}.some(function(r){return location.pathname.indexOf(r)===0}))return;var h=document.documentElement,m=localStorage.getItem('${MODO_STORAGE_KEY}'),c=localStorage.getItem('${COLOR_STORAGE_KEY}');if(m==='oscuro'||(m==='auto'&&matchMedia('(prefers-color-scheme: dark)').matches))h.classList.add('dark');if(${JSON.stringify(COLORES.map(c => c.value))}.indexOf(c)>0)h.dataset.color=c;}catch(e){}})();`;
