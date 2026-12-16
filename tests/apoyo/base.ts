/**
 * Base de las pruebas. Se BORRA y se vuelve a crear en cada corrida, así que el nombre es fijo y el
 * servidor tiene que ser local: no hay forma de apuntarla a la base de la tienda.
 */
export const NOMBRE_BASE = 'nikki_pruebas_automaticas';

export function configuracionBase() {
  const host = process.env.TEST_DB_HOST ?? '127.0.0.1';
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
    throw new Error(`Las pruebas borran su base: TEST_DB_HOST debe ser local y es "${host}".`);
  }
  return {
    host,
    port: Number(process.env.TEST_DB_PORT ?? 3306),
    user: process.env.TEST_DB_USER ?? 'root',
    password: process.env.TEST_DB_PASSWORD ?? '',
  };
}
