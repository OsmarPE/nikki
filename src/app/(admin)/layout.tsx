import { exigirSesion } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { PanelSidebar } from '@/components/panel-sidebar';
import { MODULOS, tieneAccesoModulo } from '@/lib/permisos';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await exigirSesion();

  const esAdmin = session.rol === 'admin';
  const tieneAlgunAcceso = MODULOS.some(m => tieneAccesoModulo(session, m.key));
  if (!esAdmin && !tieneAlgunAcceso) redirect('/sin-acceso');

  return (
    <SidebarProvider>
      <PanelSidebar nombre={session.nombre} rol={session.rol} permisos={session.permisos} />
      {/* min-w-0: sin esto el área de contenido crece al ancho de la tabla más ancha y en
          tablet toda la página se desplaza de lado; así solo la tabla hace scroll horizontal. */}
      <SidebarInset className="min-w-0">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
          <SidebarTrigger className="-ml-1" />
        </header>
        <main className="flex-1 bg-background overflow-auto">
          <div className="max-w-7xl mx-auto px-6 py-8">
            {children}
          </div>
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
