import { notFound } from 'next/navigation';
import { getVentaDetalle } from '@/lib/venta-detalle';
import { exigirSesion } from '@/lib/auth';
import { puedeVerVenta, tienePermiso } from '@/lib/permisos';
import { getSesionAbierta } from '@/actions/caja';
import { tokenNota } from '@/lib/nota-publica';
import VentaDetalleView from './venta-detalle-view';

interface Props {
  params: Promise<{ id: string }>;
}

export default async function VentaDetallePage({ params }: Props) {
  const { id } = await params;
  const ventaId = parseInt(id);
  if (isNaN(ventaId)) notFound();

  const [venta, session, sesionCaja] = await Promise.all([
    getVentaDetalle(ventaId),
    exigirSesion(),
    getSesionAbierta(),
  ]);

  if (!venta || !puedeVerVenta(session, venta)) notFound();

  return (
    <VentaDetalleView
      venta={venta}
      puedeAbonar={tienePermiso(session, 'ventas', 'crear')}
      puedeEditar={tienePermiso(session, 'ventas', 'editar')}
      tokenPublico={tokenNota(venta.id)}
      cajaAbierta={sesionCaja !== null}
    />
  );
}
