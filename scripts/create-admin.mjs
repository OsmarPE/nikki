/**
 * Crea un usuario administrador en la base de datos.
 * Uso: node scripts/create-admin.mjs correo@ejemplo.com ["Nombre"]
 *
 * Pide la contraseña (mínimo 8 caracteres) sin mostrarla. Sin terminal, la lee de ADMIN_PASSWORD.
 * Configura .env.local o .env antes de ejecutar.
 */

import bcrypt from 'bcryptjs';
import mysql from 'mysql2/promise';
import { config } from 'dotenv';
import readline from 'node:readline';
import { Writable } from 'node:stream';

// .env.local tiene prioridad si existe; .env sirve de respaldo.
config({ path: ['.env.local', '.env'], quiet: true });

const [email, nombre = 'Administrador'] = process.argv.slice(2);
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Uso: node scripts/create-admin.mjs correo@ejemplo.com ["Nombre"]');
  process.exit(1);
}

function preguntarOculto(texto) {
  process.stdout.write(texto);
  const mudo = new Writable({ write: (_c, _e, listo) => listo() });
  const rl = readline.createInterface({ input: process.stdin, output: mudo, terminal: true });
  return new Promise((resolve, reject) => {
    rl.on('SIGINT', () => { rl.close(); reject(new Error('Cancelado.')); });
    rl.question('', r => { rl.close(); process.stdout.write('\n'); resolve(r); });
  });
}

async function pedirPassword() {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  if (!process.stdin.isTTY) throw new Error('Sin terminal para pedir la contraseña: define ADMIN_PASSWORD.');
  const password = await preguntarOculto('Contraseña (mínimo 8 caracteres): ');
  if (password !== await preguntarOculto('Repítela: ')) throw new Error('Las contraseñas no coinciden.');
  return password;
}

let conn;
try {
  const password = await pedirPassword();
  if (password.length < 8) throw new Error('La contraseña debe tener mínimo 8 caracteres.');

  conn = await mysql.createConnection({
    host:     process.env.DB_HOST     || 'localhost',
    port:     Number(process.env.DB_PORT) || 3306,
    user:     process.env.DB_USER     || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME     || 'pos_inventario',
  });
  await conn.execute(
    'INSERT INTO usuarios (nombre, email, password_hash, rol) VALUES (?, ?, ?, ?)',
    [nombre, email, await bcrypt.hash(password, 10), 'admin']
  );
  console.log(`✅ Administrador creado: ${email}`);
} catch (e) {
  console.error(e.code === 'ER_DUP_ENTRY' ? 'Ya existe un usuario con ese correo.' : `Error: ${e.message}`);
  process.exitCode = 1;
} finally {
  await conn?.end();
}
