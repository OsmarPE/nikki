import { getSesionAbiertaDetalle } from '@/actions/caja';
import CajaGateway from './caja-gateway';

export default async function NuevaVentaPage({
  searchParams,
}: {
  searchParams: Promise<{ sustituir?: string }>;
}) {
  const [sesion, { sustituir }] = await Promise.all([getSesionAbiertaDetalle(), searchParams]);
  // Al cambiar productos de un apartado sin caja abierta: después de abrirla se sigue con ese cambio.
  const destino = sustituir && /^\d+$/.test(sustituir)
    ? `/ventas/nueva/wizard?sustituir=${sustituir}`
    : '/ventas/nueva/wizard';

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh]">
      <CajaGateway sesionInicial={sesion} destino={destino} />
    </div>
  );
}
