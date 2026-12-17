import { redirect } from 'next/navigation';
import { exigirSesion } from '@/lib/auth';

export default async function ConfiguracionPage() {
  await exigirSesion();
  redirect('/configuracion/apariencia');
}
