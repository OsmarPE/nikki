import { exigirSesion } from '@/lib/auth';
import { getUsuarios } from '@/actions/usuarios';
import UsuariosClient from './usuarios-client';

export default async function UsuariosPage() {
  const [session, usuarios] = await Promise.all([
    exigirSesion(),
    getUsuarios(),
  ]);

  return <UsuariosClient usuarios={usuarios} usuarioActualId={Number(session.sub)} />;
}
