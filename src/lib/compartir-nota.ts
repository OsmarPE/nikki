// Compartir la nota con la clienta (WhatsApp o enlace). Funciones puras: sirven en el
// navegador y en el servidor. El token lo genera el servidor (ver lib/nota-publica.ts).

export const rutaNota = (token: string) => `/nota/${token}`;
export const rutaPdfNota = (token: string) => `/nota/${token}/pdf`;

/** "lidia chin" → "Lidia". null si no hay nombre. */
export function primerNombre(nombre?: string | null): string | null {
  const p = (nombre ?? '').trim().split(/\s+/)[0];
  if (!p) return null;
  return p.charAt(0).toLocaleUpperCase('es-MX') + p.slice(1).toLocaleLowerCase('es-MX');
}

/**
 * Número para wa.me (código de país + número, solo dígitos), o null si no se reconoce.
 * Los números de 10 dígitos se toman como de México (+52).
 */
export function telefonoWhatsApp(telefono?: string | null): string | null {
  const d = (telefono ?? '').replace(/\D/g, '');
  if (d.length === 10) return `52${d}`;
  if (d.length === 12 && d.startsWith('52')) return d;
  if (d.length === 13 && d.startsWith('521')) return `52${d.slice(3)}`; // formato viejo de celulares
  return null;
}

export function mensajeNota({ clienteNombre, url, esApartado }: {
  clienteNombre?: string | null;
  url: string;
  esApartado: boolean;
}): string {
  const nombre = primerNombre(clienteNombre);
  const saludo = nombre ? `¡Hola ${nombre}! 👋` : '¡Hola! 👋';
  return esApartado
    ? `${saludo} Aquí está tu nota de Nikky. Ahí puedes ver tus abonos y lo que te falta pagar:\n${url}`
    : `${saludo} Aquí está tu nota de compra de Nikky:\n${url}`;
}

/** Con teléfono abre el chat de la clienta; sin teléfono, WhatsApp pide elegir el contacto. */
export function enlaceWhatsApp(telefono: string | null | undefined, mensaje: string): string {
  return `https://wa.me/${telefonoWhatsApp(telefono) ?? ''}?text=${encodeURIComponent(mensaje)}`;
}
