import { exigirSesion } from '@/lib/auth';
import { getClientes } from '@/actions/clientes';
import ClientesClient from './clientes-client';

export default async function ClientesPage() {
  await exigirSesion();
  const clientes = await getClientes();
  return <ClientesClient clientes={clientes} />;
}
