import bcrypt from 'bcryptjs';
import { beforeAll, expect, it } from 'vitest';
import { loginAction } from '@/actions/auth';
import { getSession } from '@/lib/auth';
import { entrarComo, insertar, vaciar } from '../apoyo/datos';

const entrar = (email: string, password: string) => {
  const fd = new FormData();
  fd.set('email', email);
  fd.set('password', password);
  return loginAction(fd).catch((e: Error) => ({ error: e.message }));
};

beforeAll(async () => {
  await vaciar();
  const password_hash = await bcrypt.hash('la-correcta', 4);
  for (const email of ['a@pruebas.local', 'b@pruebas.local']) await insertar('usuarios', { nombre: email, email, password_hash, rol: 'admin' });
});

it('entra con la contraseña correcta y la sesión vale', async () => {
  await entrarComo(null);
  expect(await entrar('a@pruebas.local', 'la-correcta')).toEqual({ error: 'REDIRECT /dashboard' });
  expect((await getSession())?.rol).toBe('admin');
});

it('tras 5 contraseñas malas bloquea incluso la correcta, solo para ese correo', async () => {
  const rs = await Promise.all(Array.from({ length: 5 }, () => entrar('a@pruebas.local', 'mala')));
  expect(rs.every(r => r?.error === 'Credenciales inválidas.')).toBe(true);
  expect((await entrar('a@pruebas.local', 'la-correcta'))?.error).toMatch(/Demasiados intentos/);
  expect((await entrar('b@pruebas.local', 'la-correcta'))?.error).toBe('REDIRECT /dashboard');
});
