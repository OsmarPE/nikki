// Clave que identifica UNA venta o UN abono. El navegador la genera una vez y la repite si tiene que
// reintentar; el servidor la guarda (migración 009) y, si ya existe, regresa lo que quedó registrado.

/** Solo navegador. `crypto.randomUUID` no existe en http:// sin TLS, por eso se usa getRandomValues. */
export function nuevaClaveOperacion(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
}

export function esClaveOperacion(clave: unknown): clave is string {
  return typeof clave === 'string' && /^[0-9a-f]{32}$/.test(clave);
}
