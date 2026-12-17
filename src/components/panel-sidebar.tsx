'use client';

import type { ComponentProps } from 'react';
import { usePathname } from 'next/navigation';
import { AppSidebar } from '@/components/app-sidebar';
import { ConfiguracionSidebar } from '@/components/configuracion-sidebar';

// El layout no se vuelve a ejecutar al navegar, así que el cambio de menú se decide aquí.
export function PanelSidebar(props: ComponentProps<typeof AppSidebar>) {
  const pathname = usePathname();
  return pathname.startsWith('/configuracion') ? <ConfiguracionSidebar /> : <AppSidebar {...props} />;
}
