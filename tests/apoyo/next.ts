// Las acciones corren fuera de Next: se sustituye lo que depende de una petición y se apunta el pool
// a la base de pruebas ANTES de que se importe lib/db.
import { afterAll, vi } from 'vitest';
import { NOMBRE_BASE, configuracionBase } from './base';
import { cookiesDePeticion } from './peticion';

const config = configuracionBase();
Object.assign(process.env, {
  JWT_SECRET: 'solo-para-pruebas',
  DB_HOST: config.host, DB_PORT: String(config.port), DB_USER: config.user, DB_PASSWORD: config.password,
  DB_NAME: NOMBRE_BASE,
});

vi.mock('next/headers', () => ({
  cookies: async () => {
    const jar = cookiesDePeticion();
    return {
      get: (n: string) => (jar.has(n) ? { name: n, value: jar.get(n) } : undefined),
      set: (n: string, v: string) => void jar.set(n, v),
      delete: (n: string) => void jar.delete(n),
    };
  },
  headers: async () => new Headers({ 'x-forwarded-for': '10.0.0.1' }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); },
  notFound: () => { throw new Error('NOT_FOUND'); },
}));

afterAll(async () => {
  const { default: pool } = await import('@/lib/db');
  await pool.end();
  global._mysqlPool = undefined;
});
