import { redirect } from 'next/navigation';
import { exigirSesion } from '@/lib/auth';
import { getUsuarios } from '@/actions/usuarios';
import ExportarClient from './exportar-client';

export default async function ExportarVentasPage() {
  const session = await exigirSesion();
  if (session.rol !== 'admin') redirect('/sin-acceso');

  const usuarios = await getUsuarios();
  return (
    <ExportarClient
      vendedores={usuarios.map(u => ({ id: u.id, nombre: u.nombre, activo: Number(u.activo) === 1 }))}
    />
  );
}
