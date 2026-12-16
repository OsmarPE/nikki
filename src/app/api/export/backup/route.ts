import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { todayLocal } from '@/lib/utils';
import pool from '@/lib/db';
import type { RowDataPacket } from 'mysql2';

// Respalda TODAS las tablas de la base (no una lista fija: así una tabla nueva no se queda fuera)
// y sus triggers. Con FOREIGN_KEY_CHECKS = 0 el orden de las tablas no importa al restaurar.
export async function GET() {
  const session = await getSession();
  if (!session || session.rol !== 'admin') {
    return new NextResponse('No autorizado', { status: 401 });
  }

  const conn = await pool.getConnection();
  try {
    // Todas las tablas se leen del mismo instante, aunque entre una venta a medio respaldo.
    await conn.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await conn.query('START TRANSACTION WITH CONSISTENT SNAPSHOT');

    const [tablaRows] = await conn.query<RowDataPacket[]>(
      `SELECT TABLE_NAME AS nombre FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME`
    );
    const tablas = tablaRows.map(t => String(t.nombre));

    const partes: string[] = [
      `-- Respaldo de la base de datos — Sistema POS`,
      `-- Generado el ${new Date().toISOString()}`,
      '',
      'SET NAMES utf8mb4;',
      'SET FOREIGN_KEY_CHECKS = 0;',
      '',
    ];

    for (const tabla of tablas) {
      const [createRows] = await conn.query<RowDataPacket[]>(`SHOW CREATE TABLE \`${tabla}\``);
      const createStmt = (createRows[0] as Record<string, string>)['Create Table'];

      partes.push(`-- ------------------------------------------------------------`);
      partes.push(`-- Tabla: ${tabla}`);
      partes.push(`-- ------------------------------------------------------------`);
      partes.push(`DROP TABLE IF EXISTS \`${tabla}\`;`);
      partes.push(`${createStmt};`);
      partes.push('');

      const [rows] = await conn.query<RowDataPacket[]>(`SELECT * FROM \`${tabla}\``);
      if (rows.length > 0) {
        const columnas = Object.keys(rows[0]);
        const columnasSql = columnas.map(c => `\`${c}\``).join(', ');
        for (const row of rows as Record<string, unknown>[]) {
          const valores = columnas.map(c => conn.escape(row[c])).join(', ');
          partes.push(`INSERT INTO \`${tabla}\` (${columnasSql}) VALUES (${valores});`);
        }
        partes.push('');
      }
    }

    // Los triggers van al final: si existieran antes de insertar, recalcularían `ultimo_abono`.
    // Sin DEFINER, para poder restaurar en un servidor con otro usuario de MySQL.
    const [triggers] = await conn.query<RowDataPacket[]>(
      `SELECT TRIGGER_NAME AS nombre, ACTION_TIMING AS momento, EVENT_MANIPULATION AS evento,
              EVENT_OBJECT_TABLE AS tabla, ACTION_STATEMENT AS cuerpo
       FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE()
       ORDER BY EVENT_OBJECT_TABLE, TRIGGER_NAME`
    );
    if (triggers.length > 0) {
      partes.push('-- Triggers', 'DELIMITER ;;');
      for (const t of triggers) {
        partes.push(
          `CREATE TRIGGER \`${t.nombre}\` ${t.momento} ${t.evento} ON \`${t.tabla}\` FOR EACH ROW`,
          `${t.cuerpo} ;;`,
        );
      }
      partes.push('DELIMITER ;', '');
    }

    partes.push('SET FOREIGN_KEY_CHECKS = 1;');

    const sql   = partes.join('\n');
    const fecha = todayLocal();

    return new NextResponse(sql, {
      status: 200,
      headers: {
        'Content-Type':        'application/sql; charset=utf-8',
        'Content-Disposition': `attachment; filename="backup-nikki-${fecha}.sql"`,
      },
    });
  } catch (e) {
    console.error(e);
    return new NextResponse('Error al generar el respaldo.', { status: 500 });
  } finally {
    await conn.rollback().catch(() => {}); // solo lectura: cierra la transacción
    conn.release();
  }
}
