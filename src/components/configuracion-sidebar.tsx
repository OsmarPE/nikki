'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronLeft, Database, SlidersHorizontal, Users } from 'lucide-react';
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarRail, useSidebar,
} from '@/components/ui/sidebar';

const SECCIONES = [
  {
    titulo: 'Personal',
    items: [{ href: '/configuracion/apariencia', label: 'Apariencia', icon: SlidersHorizontal }],
  },
  {
    titulo: 'Tienda',
    items: [
      { href: '/configuracion/usuarios', label: 'Usuarios y permisos', icon: Users },
      { href: '/configuracion/respaldo', label: 'Respaldo', icon: Database },
    ],
  },
];

// Menú de Configuración: ocupa el lugar del menú principal mientras estás en esta sección.
export function ConfiguracionSidebar() {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const cerrar = () => setOpenMobile(false);

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Volver al panel"
              className="text-sidebar-foreground/70"
              render={<Link href="/dashboard" onClick={cerrar} />}
            >
              <ChevronLeft />
              <span>Volver al panel</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        {SECCIONES.map(({ titulo, items }) => (
          <SidebarGroup key={titulo}>
            <SidebarGroupLabel className="uppercase tracking-wide text-[11px]">{titulo}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-1">
                {items.map(({ href, label, icon: Icon }) => {
                  const activo = pathname.startsWith(href);
                  return (
                    <SidebarMenuItem key={href}>
                      <SidebarMenuButton
                        isActive={activo}
                        tooltip={label}
                        render={<Link href={href} onClick={cerrar} aria-current={activo ? 'page' : undefined} />}
                      >
                        <Icon />
                        <span>{label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  );
}
