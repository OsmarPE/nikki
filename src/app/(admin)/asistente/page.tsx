import { redirect } from 'next/navigation';
import { exigirSesion } from '@/lib/auth';
import { iaConfigurada } from '@/lib/asistente-ia';
import AsistenteClient from './asistente-client';

export default async function AsistentePage() {
  const session = await exigirSesion();
  if (session.rol !== 'admin') redirect('/');
  return <AsistenteClient configurado={iaConfigurada()} nombre={session.nombre.trim().split(/\s+/)[0]} />;
}
