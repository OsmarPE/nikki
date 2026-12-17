import { exigirSesion } from '@/lib/auth';
import { getUsuarios } from '@/actions/usuarios';
import ConfiguracionClient from './configuracion-client';

export default async function ConfiguracionPage({ searchParams }: PageProps<'/configuracion'>) {
  const [session, usuarios, { seccion }] = await Promise.all([
    exigirSesion(),
    getUsuarios(),
    searchParams,
  ]);

  return (
    <ConfiguracionClient
      usuarios={usuarios}
      usuarioActualId={Number(session.sub)}
      seccionInicial={typeof seccion === 'string' ? seccion : undefined}
    />
  );
}
