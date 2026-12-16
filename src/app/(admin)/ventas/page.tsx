import { getVentas, getAbonosRecientes } from '@/actions/ventas';
import { exigirSesion } from '@/lib/auth';
import { tienePermiso } from '@/lib/permisos';
import VentasClient from './ventas-client';

export default async function VentasPage() {
  const [ventas, abonos, session] = await Promise.all([getVentas(), getAbonosRecientes(), exigirSesion()]);
  return <VentasClient ventas={ventas} abonos={abonos} puedeVender={tienePermiso(session, 'ventas', 'crear')} />;
}
