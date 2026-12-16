import fs from 'node:fs/promises';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { NOMBRE_BASE, configuracionBase } from './base';

export default async function crearBase() {
  const config = configuracionBase();
  const conn = await mysql.createConnection({ ...config, multipleStatements: true }).catch((e: { code?: string }) => {
    throw new Error(
      `No hay una base de datos de pruebas en ${config.host}:${config.port} (${e.code}). ` +
      'Necesitas MySQL o MariaDB en esta computadora; indica los datos con TEST_DB_PORT, TEST_DB_USER y ' +
      'TEST_DB_PASSWORD. Para correr solo las pruebas que no usan base: pnpm test:unit');
  });
  try {
    const [[{ desfase }]] = await conn.query<mysql.RowDataPacket[]>('SELECT TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), NOW()) AS desfase');
    if (Number(desfase) !== 0) {
      throw new Error('El servidor de pruebas debe trabajar en UTC, como el de la tienda (inícialo con --default-time-zone=+00:00).');
    }
    await conn.query(`DROP DATABASE IF EXISTS ${NOMBRE_BASE}; CREATE DATABASE ${NOMBRE_BASE} CHARACTER SET utf8mb4; USE ${NOMBRE_BASE}`);
    const carpeta = path.resolve(import.meta.dirname, '../../database/migrations');
    const archivos = (await fs.readdir(carpeta)).filter(f => f.endsWith('.sql')).sort();
    // Dos veces: `pnpm db:schema` vuelve a correr todas, así que deben poder repetirse.
    for (const archivo of [...archivos, ...archivos]) {
      await conn.query(await fs.readFile(path.join(carpeta, archivo), 'utf-8'));
    }
  } finally {
    await conn.end();
  }
}
