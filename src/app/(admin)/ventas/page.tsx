import { exigirSesion } from '@/lib/auth';
import { tienePermiso } from '@/lib/permisos';
import { contarVentas, getMovimientosDia, listarAbonos, listarVentas } from '@/lib/ventas-consultas';
import { leerFiltrosVentas, type FiltrosVentas, type ParametrosUrl } from '@/lib/ventas-filtros';
import VentasClient, { type DatosVentas } from './ventas-client';

async function cargar(filtros: FiltrosVentas): Promise<DatosVentas> {
  if (filtros.fecha) return { tipo: 'dia', movimientos: await getMovimientosDia(filtros) };
  if (filtros.vista === 'abonos') return { tipo: 'abonos', lista: await listarAbonos(filtros) };
  const [lista, conteos] = await Promise.all([listarVentas(filtros), contarVentas()]);
  return { tipo: 'ventas', lista, conteos };
}

export default async function VentasPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const filtros = leerFiltrosVentas(await searchParams);
  const [session, datos] = await Promise.all([exigirSesion(), cargar(filtros)]);
  return <VentasClient filtros={filtros} datos={datos} puedeVender={tienePermiso(session, 'ventas', 'crear')} />;
}
