import { exigirSesion } from '@/lib/auth';
import { listarMovimientos } from '@/lib/inventario-consultas';
import { leerBusqueda, leerPagina, type ParametrosUrl } from '@/lib/ventas-filtros';
import { getProductos } from '@/actions/productos';
import InventarioClient from './inventario-client';

export default async function InventarioPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const sp = await searchParams;
  const filtros = { busqueda: leerBusqueda(sp.q), pagina: leerPagina(sp.p) };
  const [session, movimientos, productos] = await Promise.all([
    exigirSesion(),
    listarMovimientos(filtros.busqueda, filtros.pagina),
    getProductos(),
  ]);
  return (
    <InventarioClient
      filtros={filtros}
      movimientos={movimientos}
      productos={productos}
      permisos={{
        // Bajar piezas sin venta (salida manual o borrar una entrada): solo administradores.
        eliminar: session.rol === 'admin',
        salidas: session.rol === 'admin',
      }}
    />
  );
}
