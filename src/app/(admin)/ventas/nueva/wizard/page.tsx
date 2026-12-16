import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSesionAbierta } from '@/actions/caja';
import { getClientes } from '@/actions/clientes';
import { getProductos } from '@/actions/productos';
import { getNotaParaSustituir } from '@/actions/ventas';
import { exigirSesion } from '@/lib/auth';
import { tienePermiso } from '@/lib/permisos';
import { SinPermisoVender } from '../sin-permiso';
import NuevaVentaClient from './nueva-venta-client';

// `?sustituir=<id>`: cambiar productos de un apartado. El wizard arranca con los
// productos y la clienta de esa nota; al confirmar, la nota vieja se cancela y sus
// abonos pasan a la nueva (ver procesarVenta).
export default async function WizardVentaPage({
  searchParams,
}: {
  searchParams: Promise<{ sustituir?: string }>;
}) {
  const { sustituir } = await searchParams;
  const sustituirId = sustituir && /^\d+$/.test(sustituir) ? Number(sustituir) : null;

  const session = await exigirSesion();
  if (!tienePermiso(session, 'ventas', sustituirId ? 'editar' : 'crear')) {
    return <SinPermisoVender cambiarNota={sustituirId !== null} />;
  }

  const [sesion, clientes, productos, nota] = await Promise.all([
    getSesionAbierta(),
    getClientes(),
    getProductos(),
    sustituirId ? getNotaParaSustituir(sustituirId) : Promise.resolve(null),
  ]);

  // Si no hay caja abierta, volver al gateway (y regresar aquí después de abrirla)
  if (!sesion) redirect(sustituirId ? `/ventas/nueva?sustituir=${sustituirId}` : '/ventas/nueva');

  if (nota && 'error' in nota) {
    return (
      <div className="max-w-md mx-auto mt-16 rounded-xl border border-border bg-card px-5 py-6 text-center space-y-3">
        <p className="text-sm font-medium">No se pueden cambiar los productos de esta nota</p>
        <p className="text-sm text-muted-foreground">{nota.error}</p>
        <Link href={`/ventas/${sustituirId}`} className="inline-block text-sm font-medium underline underline-offset-2">
          Volver a la nota
        </Link>
      </div>
    );
  }

  return (
    <NuevaVentaClient
      sesionCajaId={sesion.id}
      clientesIniciales={clientes}
      productosIniciales={productos}
      sustituir={nota}
    />
  );
}
