'use server';

import { revalidatePath } from 'next/cache';
import bcrypt from 'bcryptjs';
import pool from '@/lib/db';
import { getSession } from '@/lib/auth';
import { desbloquearUsuario } from '@/lib/intentos-login';
import type { RowDataPacket, ResultSetHeader } from 'mysql2';
import type { Usuario, Rol } from '@/types';
import { usuarioSchema, usuarioEditSchema, passwordSchema } from '@/lib/validations';
import { MODULOS, type Modulo, type PermisosMap } from '@/lib/permisos';

const idValido = (id: unknown): id is number => Number.isInteger(id) && Number(id) > 0;
const DATOS_INVALIDOS = 'Datos inválidos.';

export async function getUsuarios(): Promise<Usuario[]> {
  const session = await getSession();
  if (!session || session.rol !== 'admin') return [];

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, nombre, email, rol, activo, creado_at FROM usuarios ORDER BY nombre ASC`
  );
  return rows as Usuario[];
}

export async function crearUsuario(data: {
  nombre: string; email: string; password: string; rol: Rol;
}) {
  const session = await getSession();
  if (!session || session.rol !== 'admin') return { error: 'Sin permiso.' };

  // Los formularios validan lo mismo, pero una acción se puede llamar sin pasar por ellos.
  const v = usuarioSchema.safeParse(data);
  if (!v.success) return { error: v.error.issues[0]?.message ?? DATOS_INVALIDOS };
  const { nombre, email, password, rol } = v.data;

  const hash = await bcrypt.hash(password, 10);
  try {
    await pool.query<ResultSetHeader>(
      `INSERT INTO usuarios (nombre, email, password_hash, rol) VALUES (?, ?, ?, ?)`,
      [nombre, email, hash, rol]
    );
    revalidatePath('/configuracion/usuarios');
    return { success: true };
  } catch (e: unknown) {
    const err = e as { code?: string };
    if (err.code === 'ER_DUP_ENTRY') return { error: 'Ese correo ya está registrado.' };
    return { error: 'Error al crear usuario.' };
  }
}

export async function actualizarUsuario(id: number, data: {
  nombre?: string; email?: string; rol?: Rol;
}) {
  const session = await getSession();
  if (!session || session.rol !== 'admin') return { error: 'Sin permiso.' };

  if (!idValido(id)) return { error: DATOS_INVALIDOS };
  const v = usuarioEditSchema.partial().safeParse(data);
  if (!v.success) return { error: v.error.issues[0]?.message ?? DATOS_INVALIDOS };

  // No permitir que un admin se quite a sí mismo el rol de admin (evita quedar bloqueado).
  if (v.data.rol && v.data.rol !== 'admin' && Number(session.sub) === id) {
    return { error: 'No puedes quitarte tu propio rol de administrador.' };
  }

  // Lista fija: los nombres de columna nunca salen de lo que manda el navegador.
  const campos = (['nombre', 'email', 'rol'] as const).filter(c => v.data[c] !== undefined);
  if (campos.length === 0) return { error: 'Sin campos para actualizar.' };

  const fields = campos.map(c => `${c} = ?`).join(', ');
  const values = campos.map(c => v.data[c]);

  try {
    await pool.query(`UPDATE usuarios SET ${fields} WHERE id = ?`, [...values, id]);
    revalidatePath('/configuracion/usuarios');
    return { success: true };
  } catch (e: unknown) {
    const err = e as { code?: string };
    if (err.code === 'ER_DUP_ENTRY') return { error: 'Ese correo ya está registrado.' };
    return { error: 'Error al actualizar usuario.' };
  }
}

export async function resetearPasswordUsuario(id: number, password: string) {
  const session = await getSession();
  if (!session || session.rol !== 'admin') return { error: 'Sin permiso.' };

  const v = passwordSchema.safeParse({ password });
  if (!idValido(id)) return { error: DATOS_INVALIDOS };
  if (!v.success) return { error: v.error.issues[0]?.message ?? DATOS_INVALIDOS };

  const hash = await bcrypt.hash(v.data.password, 10);
  await pool.query(`UPDATE usuarios SET password_hash = ? WHERE id = ?`, [hash, id]);
  await desbloquearUsuario(id);
  return { success: true };
}

export async function cambiarActivoUsuario(id: number, activo: boolean) {
  const session = await getSession();
  if (!session || session.rol !== 'admin') return { error: 'Sin permiso.' };

  if (!idValido(id)) return { error: DATOS_INVALIDOS };
  if (!activo && Number(session.sub) === id) {
    return { error: 'No puedes desactivar tu propia cuenta.' };
  }

  await pool.query(`UPDATE usuarios SET activo = ? WHERE id = ?`, [activo ? 1 : 0, id]);
  revalidatePath('/configuracion/usuarios');
  return { success: true };
}

export async function eliminarUsuario(id: number) {
  const session = await getSession();
  if (!session || session.rol !== 'admin') return { error: 'Sin permiso.' };

  if (!idValido(id)) return { error: DATOS_INVALIDOS };
  if (Number(session.sub) === id) {
    return { error: 'No puedes eliminar tu propia cuenta.' };
  }

  const [[ventas], [cajas], [movs]] = await Promise.all([
    pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM ventas WHERE usuario_id = ?`, [id]),
    pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM sesiones_caja WHERE usuario_id = ? OR cerrada_por = ?`, [id, id]),
    pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM movimientos_inventario WHERE usuario_id = ?`, [id]),
  ]);
  const tieneHistorial = [ventas, cajas, movs].some(r => Number(r[0].n) > 0);
  if (tieneHistorial) {
    return { error: 'No se puede eliminar: este usuario tiene ventas, cajas o movimientos de inventario registrados. Desactívalo en su lugar.' };
  }

  await pool.query(`DELETE FROM usuarios WHERE id = ?`, [id]);
  revalidatePath('/configuracion/usuarios');
  return { success: true };
}

export async function getPermisosUsuario(usuarioId: number): Promise<PermisosMap> {
  const session = await getSession();
  if (!session || session.rol !== 'admin') return {};

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT modulo, ver, crear, editar, eliminar FROM permisos_usuario WHERE usuario_id = ?`,
    [usuarioId]
  );
  const permisos: PermisosMap = {};
  for (const r of rows) {
    permisos[r.modulo as Modulo] = {
      ver:      Number(r.ver) === 1,
      crear:    Number(r.crear) === 1,
      editar:   Number(r.editar) === 1,
      eliminar: Number(r.eliminar) === 1,
    };
  }
  return permisos;
}

// Los cambios aplican la próxima vez que ese usuario inicie sesión — los
// permisos viven en el JWT, no se releen de la base en cada request (a
// diferencia del rol, la contraseña y `activo`; ver getSession en lib/auth.ts).
export async function guardarPermisosUsuario(usuarioId: number, permisos: PermisosMap) {
  const session = await getSession();
  if (!session || session.rol !== 'admin') return { error: 'Sin permiso.' };
  if (!idValido(usuarioId) || !permisos || typeof permisos !== 'object') return { error: DATOS_INVALIDOS };

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const { key: modulo } of MODULOS) {
      const p = permisos[modulo] ?? { ver: false, crear: false, editar: false, eliminar: false };
      await conn.query(
        `INSERT INTO permisos_usuario (usuario_id, modulo, ver, crear, editar, eliminar)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE ver = VALUES(ver), crear = VALUES(crear), editar = VALUES(editar), eliminar = VALUES(eliminar)`,
        [usuarioId, modulo, p.ver ? 1 : 0, p.crear ? 1 : 0, p.editar ? 1 : 0, p.eliminar ? 1 : 0]
      );
    }
    await conn.commit();
    revalidatePath('/configuracion/usuarios');
    return { success: true };
  } catch (e) {
    await conn.rollback();
    console.error(e);
    return { error: 'Error al guardar permisos.' };
  } finally {
    conn.release();
  }
}
