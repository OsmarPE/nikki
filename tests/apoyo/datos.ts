import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import pool from '@/lib/db';
import { cookieName, huellaSesion, signToken } from '@/lib/auth';
import type { Accion, Modulo, PermisosMap } from '@/lib/permisos';
import { abrirCaja } from '@/actions/caja';
import { procesarVenta, registrarAbono } from '@/actions/ventas';

export const clave = () => randomBytes(16).toString('hex');
const sufijo = () => randomBytes(4).toString('hex');

export async function filas(sql: string, params: unknown[] = []): Promise<RowDataPacket[]> {
  return (await pool.query<RowDataPacket[]>(sql, params))[0];
}
export async function insertar(tabla: string, datos: Record<string, unknown>): Promise<number> {
  return (await pool.query<ResultSetHeader>(`INSERT INTO ${tabla} SET ?`, [datos]))[0].insertId;
}

/** Deja la base sin datos. */
export async function vaciar() {
  const conn = await pool.getConnection();
  try {
    const [tablas] = await conn.query<RowDataPacket[]>(
      `SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'`);
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const { t } of tablas) await conn.query('TRUNCATE TABLE ??', [t]);
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');
  } finally {
    conn.release();
  }
}

export interface Persona { id: number; nombre: string; rol: 'admin' | 'vendedor'; permisos?: PermisosMap; hash: string }

type Permisos = Partial<Record<Modulo, Accion[]>>;

export async function crearPersona(nombre: string, rol: 'admin' | 'vendedor', dar: Permisos = {}): Promise<Persona> {
  const hash = `hash-${sufijo()}`;
  const id = await insertar('usuarios', { nombre, email: `${sufijo()}@pruebas.local`, password_hash: hash, rol });
  const permisos: PermisosMap = {};
  for (const [modulo, acciones] of Object.entries(dar) as [Modulo, Accion[]][]) {
    permisos[modulo] = {
      ver: acciones.includes('ver'), crear: acciones.includes('crear'),
      editar: acciones.includes('editar'), eliminar: acciones.includes('eliminar'),
    };
  }
  return { id, nombre, rol, permisos: rol === 'admin' ? undefined : permisos, hash };
}

/** Las acciones siguientes corren como esta persona (null = sin sesión). */
export async function entrarComo(p: Persona | null) {
  const jar = await cookies();
  if (!p) return void jar.delete(cookieName());
  jar.set(cookieName(), await signToken({
    sub: String(p.id), nombre: p.nombre, email: 'x@pruebas.local', rol: p.rol, permisos: p.permisos,
    huella: huellaSesion(p.id, p.hash),
  }));
}

export async function crearProducto(datos: { precio: number; stock?: number; precio_descuento?: number | null; marca_id?: number; activo?: number; nombre?: string }) {
  return insertar('productos', { sku: `P-${sufijo()}`, nombre: 'Producto', stock: 100, ...datos });
}
export const crearCliente = (nombre = 'Clienta') => insertar('clientes', { nombre });

export async function abrir(saldo = 0): Promise<number> {
  const r = await abrirCaja(saldo);
  if (!('id' in r) || !r.id) throw new Error(r.error);
  return r.id;
}

type EntradaVenta = Parameters<typeof procesarVenta>[0];

export const contado = (caja: number, lineas: EntradaVenta['lineas'], totalEsperado: number, extra: Partial<EntradaVenta> = {}) =>
  procesarVenta({ clave: clave(), lineas, totalEsperado, sesion_caja_id: caja, metodo_pago: 'efectivo', ...extra });

export const apartado = (caja: number, cliente: number, lineas: EntradaVenta['lineas'], totalEsperado: number, anticipo = 0, extra: Partial<EntradaVenta> = {}) =>
  procesarVenta({
    clave: clave(), lineas, totalEsperado, sesion_caja_id: caja, tipo_venta: 'credito', cliente_id: cliente,
    abonoInicial: anticipo ? { monto: anticipo, metodo_pago: 'efectivo' } : null, ...extra,
  });

export const abonar = (caja: number, venta: number, monto: number, extra: Partial<Parameters<typeof registrarAbono>[0]> = {}) =>
  registrarAbono({ clave: clave(), venta_id: venta, monto, metodo_pago: 'efectivo', sesion_caja_id: caja, ...extra });

/** Exige que la venta haya quedado y devuelve su id. */
export async function ventaOk(r: Promise<Awaited<ReturnType<typeof procesarVenta>>>): Promise<number> {
  const x = await r;
  if (x.error !== undefined) throw new Error(x.error);
  return x.ventaId;
}

export const stock = async (id: number) => Number((await filas('SELECT stock FROM productos WHERE id = ?', [id]))[0].stock);
export const cuantas = async (tabla: string, donde = '1', params: unknown[] = []) =>
  Number((await filas(`SELECT COUNT(*) AS n FROM ${tabla} WHERE ${donde}`, params))[0].n);
