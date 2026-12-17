import { exigirSesion } from '@/lib/auth';
import AparienciaClient from './apariencia-client';

export default async function AparienciaPage() {
  await exigirSesion();
  return <AparienciaClient />;
}
