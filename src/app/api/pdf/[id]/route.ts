import { NextRequest, NextResponse } from 'next/server';
import { getVentaDetalle } from '@/actions/ventas';
import { getSession } from '@/lib/auth';
import { generarPdfNota } from '@/lib/pdf-nota';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) return new NextResponse('No autorizado', { status: 401 });

  const { id } = await params;
  const ventaId = parseInt(id);
  if (isNaN(ventaId)) return new NextResponse('ID inválido', { status: 400 });

  const venta = await getVentaDetalle(ventaId);
  if (!venta) return new NextResponse('Venta no encontrada', { status: 404 });

  // Igual que en el detalle de venta: una venta a crédito es visible para
  // cualquier vendedor, porque cualquiera con caja abierta puede cobrarla.
  if (session.rol !== 'admin' && venta.tipo_venta !== 'credito' && String(venta.usuario_id) !== session.sub) {
    return new NextResponse('Sin permiso', { status: 403 });
  }

  const bytes = await generarPdfNota(venta);

  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      'Content-Type':        'application/pdf',
      'Content-Disposition': `inline; filename="comprobante-${venta.folio}.pdf"`,
    },
  });
}
