import { NextResponse } from 'next/server';
import { getVentaDetalle } from '@/lib/venta-detalle';
import { ventaIdDeToken } from '@/lib/nota-publica';
import { generarPdfNota } from '@/lib/pdf-nota';

// PDF de la nota por enlace público (opción "Copiar enlace del PDF" y "Descargar" de la página
// /nota/<token>). Sin sesión: solo con el token firmado. Mismo PDF que /api/pdf/[id].
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ventaId = ventaIdDeToken(token);
  const venta = ventaId ? await getVentaDetalle(ventaId) : null;
  if (!venta) return new NextResponse('Nota no encontrada', { status: 404 });

  const bytes = await generarPdfNota(venta);
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      'Content-Type':        'application/pdf',
      'Content-Disposition': `inline; filename="nota-${venta.folio}.pdf"`,
      // Siempre la versión al día (un apartado cambia con cada abono) y fuera de buscadores.
      'Cache-Control':       'no-store',
      'X-Robots-Tag':        'noindex, nofollow',
    },
  });
}
