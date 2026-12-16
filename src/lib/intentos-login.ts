import type { RowDataPacket } from 'mysql2';
import pool from '@/lib/db';

// Límite de intentos de login (migración 010). Son dos:
// - Por correo desde una misma IP: frena a quien adivina sin bloquear a la dueña de la cuenta, que
//   entra desde otra conexión.
// - Por correo sumando todas las IP: respaldo por si cambian de IP (o la falsifican, porque
//   x-forwarded-for lo puede escribir el cliente). Es alto para que no sea fácil dejar a alguien fuera.
export const MINUTOS_BLOQUEO = 15;
const MAX_POR_IP = 5;
const MAX_POR_CORREO = 50;

/**
 * Cuenta este intento y dice si se permite. Se cuenta ANTES de revisar la contraseña, para que
 * muchos intentos simultáneos no se cuelen. Si la tabla falla, deja pasar: un problema aquí no debe
 * impedir que la tienda abra.
 */
export async function intentoPermitido(email: string, ip: string): Promise<boolean> {
  try {
    // MySQL evalúa las asignaciones en orden: `intentos` usa el `inicio` anterior.
    await pool.query(
      `INSERT INTO intentos_login (email, ip) VALUES (?, ?), (?, '')
       ON DUPLICATE KEY UPDATE
         intentos = IF(inicio < NOW() - INTERVAL ? MINUTE, 1, intentos + 1),
         inicio   = IF(inicio < NOW() - INTERVAL ? MINUTE, NOW(), inicio)`,
      [email, ip, email, MINUTOS_BLOQUEO, MINUTOS_BLOQUEO]
    );
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT ip, intentos FROM intentos_login WHERE email = ? AND ip IN (?, '')`, [email, ip]
    );
    return rows.every(r => Number(r.intentos) <= (r.ip === '' ? MAX_POR_CORREO : MAX_POR_IP));
  } catch (e) {
    console.error('No se pudo revisar el límite de intentos de login:', e);
    return true;
  }
}

/** Tras entrar bien: esa IP empieza de cero. Aprovecha para borrar registros viejos. */
export async function olvidarIntentos(email: string, ip: string): Promise<void> {
  await pool.query(
    `DELETE FROM intentos_login WHERE (email = ? AND ip = ?) OR inicio < NOW() - INTERVAL 1 DAY`, [email, ip]
  ).catch(e => console.error(e));
}

/** Al restablecer una contraseña, la persona puede entrar de inmediato. */
export async function desbloquearUsuario(usuarioId: number): Promise<void> {
  await pool.query(
    `DELETE FROM intentos_login WHERE email = (SELECT email FROM usuarios WHERE id = ?)`, [usuarioId]
  ).catch(e => console.error(e));
}
