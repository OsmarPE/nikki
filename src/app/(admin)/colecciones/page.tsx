import { exigirSesion } from '@/lib/auth';
import { getColecciones } from '@/actions/catalogos';
import ColeccionesClient from './colecciones-client';

export default async function ColeccionesPage() {
  await exigirSesion();
  const items = await getColecciones(true);
  return <ColeccionesClient items={items} />;
}
