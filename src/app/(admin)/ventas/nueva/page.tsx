import { getSesionAbiertaDetalle } from '@/actions/caja';
import { exigirSesion } from '@/lib/auth';
import { tienePermiso } from '@/lib/permisos';
import CajaGateway from './caja-gateway';
import { SinPermisoVender } from './sin-permiso';

export default async function NuevaVentaPage({
  searchParams,
}: {
  searchParams: Promise<{ sustituir?: string }>;
}) {
  const [session, sesion, { sustituir }] = await Promise.all([exigirSesion(), getSesionAbiertaDetalle(), searchParams]);
  const cambiarNota = !!sustituir && /^\d+$/.test(sustituir);
  if (!tienePermiso(session, 'ventas', cambiarNota ? 'editar' : 'crear')) return <SinPermisoVender cambiarNota={cambiarNota} />;

  // Al cambiar productos de un apartado sin caja abierta: después de abrirla se sigue con ese cambio.
  const destino = cambiarNota
    ? `/ventas/nueva/wizard?sustituir=${sustituir}`
    : '/ventas/nueva/wizard';

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh]">
      <CajaGateway sesionInicial={sesion} destino={destino} />
    </div>
  );
}
