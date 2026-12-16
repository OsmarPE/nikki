import { exigirSesion } from '@/lib/auth';
import { getSesionesCaja, getResumenCajaHoy } from '@/actions/caja';
import CajaClient from './caja-client';

export default async function CajaPage() {
  const session = await exigirSesion();
  const [sesiones, resumen] = await Promise.all([
    getSesionesCaja(),
    getResumenCajaHoy(),
  ]);

  return (
    <CajaClient
      sesiones={sesiones}
      resumen={resumen}
      usuarioActualId={Number(session.sub)}
      esAdmin={session.rol === 'admin'}
    />
  );
}
