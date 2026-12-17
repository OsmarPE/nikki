import type { RowDataPacket } from 'mysql2';
import pool from '@/lib/db';
import { todayLocal } from '@/lib/utils';

const LIMITE_POR_DEFECTO = 100;

/** Preguntas por día de toda la tienda (ASISTENTE_LIMITE_DIARIO; 0 = apagado). */
export function limiteDiario(): number {
  const n = Number(process.env.ASISTENTE_LIMITE_DIARIO?.trim() || NaN);
  return Number.isSafeInteger(n) && n >= 0 ? n : LIMITE_POR_DEFECTO;
}

/**
 * Cuenta esta pregunta y dice si cabe en el tope de hoy. Se cuenta ANTES de llamar a la IA, para que
 * varias a la vez no se pasen. Si la tabla falla lanza el error: al revés que en el login, aquí sin
 * conteo no hay tope de gasto, así que no se pregunta.
 */
export async function contarPregunta(): Promise<boolean> {
  const hoy = todayLocal();
  await pool.query(
    `INSERT INTO asistente_uso (dia) VALUES (?) ON DUPLICATE KEY UPDATE preguntas = preguntas + 1`, [hoy]
  );
  const [rows] = await pool.query<RowDataPacket[]>(`SELECT preguntas FROM asistente_uso WHERE dia = ?`, [hoy]);
  return Number(rows[0].preguntas) <= limiteDiario();
}
