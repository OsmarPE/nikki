import { exigirSesion } from '@/lib/auth';
import { getMovimientos } from '@/actions/inventario';
import { getProductos } from '@/actions/productos';
import InventarioClient from './inventario-client';

export default async function InventarioPage() {
  const [session, movimientos, productos] = await Promise.all([
    exigirSesion(),
    getMovimientos(),
    getProductos(),
  ]);
  return (
    <InventarioClient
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
