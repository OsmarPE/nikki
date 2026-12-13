import { createHmac, timingSafeEqual } from 'crypto';

// Enlace público de una nota (/nota/<token>) para mandársela a la clienta por WhatsApp.
//
// El token es "<id>-<firma>": la firma es un HMAC del id con JWT_SECRET, así que no se
// guarda nada en la base de datos y no se puede adivinar el enlace de otra nota cambiando
// el número (a diferencia de /api/pdf/<id>, que además pide sesión). Solo servidor.
//
// Cambiar JWT_SECRET invalida todos los enlaces ya enviados (y cierra todas las sesiones).

const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret && process.env.NODE_ENV === 'production') {
  throw new Error('JWT_SECRET no está definido.');
}
const secreto = jwtSecret ?? 'fallback-secret-solo-para-desarrollo';

function firma(ventaId: number): string {
  return createHmac('sha256', secreto).update(`nota-publica:${ventaId}`).digest('base64url').slice(0, 16);
}

export function tokenNota(ventaId: number): string {
  return `${ventaId}-${firma(ventaId)}`;
}

/** Id de la venta si el token es válido; null si no. */
export function ventaIdDeToken(token: string): number | null {
  const m = /^(\d{1,10})-([A-Za-z0-9_-]{16})$/.exec(token);
  if (!m) return null;
  const id = Number(m[1]);
  const esperada = Buffer.from(firma(id));
  const recibida = Buffer.from(m[2]);
  return esperada.length === recibida.length && timingSafeEqual(esperada, recibida) ? id : null;
}
