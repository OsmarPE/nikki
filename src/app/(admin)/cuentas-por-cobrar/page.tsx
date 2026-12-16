import { exigirSesion } from '@/lib/auth';
import { getCuentasPorCobrar } from '@/actions/ventas';
import CuentasPorCobrarClient from './cuentas-cobrar-client';

export default async function CuentasPorCobrarPage() {
  await exigirSesion();
  const cuentas = await getCuentasPorCobrar();
  return <CuentasPorCobrarClient cuentas={cuentas} />;
}
