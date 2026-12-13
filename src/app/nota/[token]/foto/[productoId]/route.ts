import { NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2';
import pool from '@/lib/db';
import { ventaIdDeToken } from '@/lib/nota-publica';
import { leerImagenSubida, UPLOAD_URL_PREFIX } from '@/lib/uploads';

// Foto de un producto para la página pública de la nota. /uploads pide sesión, así que aquí
// solo se entregan las fotos de los productos que vienen en ESA nota (token válido).
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string; productoId: string }> },
) {
  const { token, productoId } = await params;
  const ventaId = ventaIdDeToken(token);
  if (!ventaId || !/^\d+$/.test(productoId)) return new NextResponse('No encontrado', { status: 404 });

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT p.imagen_url FROM detalles_ventas dv JOIN productos p ON p.id = dv.producto_id
     WHERE dv.venta_id = ? AND dv.producto_id = ? LIMIT 1`,
    [ventaId, Number(productoId)],
  );
  const url = String(rows[0]?.imagen_url ?? '');
  if (!url.startsWith(UPLOAD_URL_PREFIX)) return new NextResponse('No encontrado', { status: 404 });

  const imagen = await leerImagenSubida(url.slice(UPLOAD_URL_PREFIX.length));
  if (!imagen) return new NextResponse('No encontrado', { status: 404 });
  return new NextResponse(new Uint8Array(imagen.buffer), {
    headers: { 'Content-Type': imagen.tipo, 'Cache-Control': 'private, max-age=86400' },
  });
}
