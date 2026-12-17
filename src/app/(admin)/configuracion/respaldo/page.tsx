import { exigirSesion } from '@/lib/auth';
import RespaldoClient from './respaldo-client';

export default async function RespaldoPage() {
  await exigirSesion();
  return <RespaldoClient />;
}
