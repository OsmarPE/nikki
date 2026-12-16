import { cache } from 'react';
import { createHmac, timingSafeEqual } from 'crypto';
import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { RowDataPacket } from 'mysql2';
import pool from '@/lib/db';
import type { PermisosMap } from '@/lib/permisos';

// FIX: lanzar error en producción si JWT_SECRET no está configurado
const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret && process.env.NODE_ENV === 'production') {
  throw new Error('JWT_SECRET no está definido. Configura la variable de entorno antes de iniciar en producción.');
}
const secret = new TextEncoder().encode(jwtSecret ?? 'fallback-secret-solo-para-desarrollo');

const COOKIE = 'pos_session';
const EXPIRY = '7d';

export interface JWTPayload {
  sub: string;
  nombre: string;
  email: string;
  rol: 'admin' | 'vendedor';
  // Permisos granulares por módulo — solo se usan cuando rol === 'vendedor'.
  // Se calculan una vez al iniciar sesión (ver loginAction); si un admin
  // cambia los permisos de alguien después, el cambio aplica hasta que esa
  // persona vuelva a iniciar sesión. (Rol, contraseña y `activo` sí se revisan
  // en cada petición, ver getSession.)
  permisos?: PermisosMap;
  /** Huella de la contraseña con la que se inició sesión (ver huellaSesion). */
  huella?: string;
  iat?: number;
  exp?: number;
}

export async function signToken(payload: Omit<JWTPayload, 'iat' | 'exp'>): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(EXPIRY)
    .sign(secret);
}

export async function verifyToken(token: string): Promise<JWTPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secret);
    return payload as unknown as JWTPayload;
  } catch {
    return null;
  }
}

/**
 * Va dentro del token: al cambiar la contraseña deja de coincidir y la sesión se cierra en todos
 * los dispositivos, sin guardar nada más en la base. Es un HMAC porque el contenido de un JWT se
 * puede leer.
 */
export function huellaSesion(usuarioId: number | string, passwordHash: string): string {
  return createHmac('sha256', secret).update(`sesion:${usuarioId}:${passwordHash}`).digest('base64url').slice(0, 22);
}

/**
 * Sesión actual, o null. Además de la firma del token, revisa en la base que la cuenta siga activa,
 * con el mismo rol y la misma contraseña: si no, quien tuviera la cookie conservaría el acceso
 * hasta 7 días. `cache` evita repetir la consulta dentro de un mismo render.
 */
export const getSession = cache(async (): Promise<JWTPayload | null> => {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE)?.value;
  if (!token) return null;
  const session = await verifyToken(token);
  if (!session?.huella) return null;

  const [rows] = await pool.query<RowDataPacket[]>(
    'SELECT rol, activo, password_hash FROM usuarios WHERE id = ?', [session.sub]
  );
  const usuario = rows[0];
  if (!usuario || Number(usuario.activo) !== 1 || usuario.rol !== session.rol) return null;
  const esperada = Buffer.from(huellaSesion(session.sub, usuario.password_hash));
  const recibida = Buffer.from(String(session.huella));
  return esperada.length === recibida.length && timingSafeEqual(esperada, recibida) ? session : null;
});

/**
 * Para páginas del panel: si la sesión ya no vale, manda a /login. Cada página la llama porque el
 * layout no se vuelve a ejecutar al navegar y el middleware solo revisa la firma del token.
 */
export async function exigirSesion(): Promise<JWTPayload> {
  const session = await getSession();
  if (!session) redirect('/login');
  return session;
}

export function cookieName() {
  return COOKIE;
}
