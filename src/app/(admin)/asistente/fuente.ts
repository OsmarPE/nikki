import localFont from 'next/font/local';

// La misma tipografía del login: saludo y respuestas.
export const lora = localFont({
  src: [{ path: '../../(auth)/login/fonts/lora-latin.woff2', weight: '400 700', style: 'normal' }],
  display: 'swap',
});
