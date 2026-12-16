import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Dos grupos: `unit` no necesita nada; `db` corre las acciones reales contra una base MySQL/MariaDB
// LOCAL que las pruebas borran y crean solas (tests/apoyo/base.ts). Nunca se lee el .env.
const alias = { '@': path.resolve(import.meta.dirname, 'src') };

export default defineConfig({
  test: {
    projects: [
      { resolve: { alias }, test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] } },
      {
        resolve: { alias },
        test: {
          name: 'db',
          include: ['tests/db/**/*.test.ts'],
          globalSetup: ['tests/apoyo/crear-base.ts'],
          setupFiles: ['tests/apoyo/next.ts'],
          // Comparten la base: un archivo a la vez.
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
