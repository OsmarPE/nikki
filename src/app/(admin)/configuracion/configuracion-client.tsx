'use client';

import { useState } from 'react';
import { Database, SlidersHorizontal, Users } from 'lucide-react';
import { Text } from '@/components/ui/text';
import { cn } from '@/lib/utils';
import type { Usuario } from '@/types';
import SeccionApariencia from './seccion-apariencia';
import SeccionUsuarios from './seccion-usuarios';
import SeccionRespaldo from './seccion-respaldo';

const GRUPOS = [
  { titulo: 'Personal', items: [{ id: 'apariencia', label: 'Apariencia', icon: SlidersHorizontal }] },
  {
    titulo: 'Tienda',
    items: [
      { id: 'usuarios', label: 'Usuarios y permisos', icon: Users },
      { id: 'respaldo', label: 'Respaldo', icon: Database },
    ],
  },
];
const IDS = GRUPOS.flatMap(g => g.items.map(i => i.id));

interface Props {
  usuarios: Usuario[];
  usuarioActualId: number;
  seccionInicial?: string;
}

export default function ConfiguracionClient({ usuarios, usuarioActualId, seccionInicial }: Props) {
  const [seccion, setSeccion] = useState(
    seccionInicial && IDS.includes(seccionInicial) ? seccionInicial : IDS[0],
  );

  // Queda en la dirección para volver a la misma sección al recargar, sin pedir nada al servidor.
  function elegir(id: string) {
    setSeccion(id);
    window.history.replaceState(null, '', `?seccion=${id}`);
  }

  return (
    <div className="space-y-6">
      <div>
        <Text as="h2" variant="title">Configuración</Text>
        <Text variant="description">Personaliza el panel y administra usuarios, permisos y respaldo</Text>
      </div>

      <div className="flex flex-col gap-6 md:flex-row md:gap-8">
        <nav aria-label="Secciones de configuración" className="shrink-0 space-y-5 border-b border-border pb-6 md:w-48 md:border-b-0 md:pb-0">
          {GRUPOS.map(g => (
            <div key={g.titulo}>
              <p className="mb-1.5 px-2.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{g.titulo}</p>
              <ul className="space-y-0.5">
                {g.items.map(({ id, label, icon: Icon }) => (
                  <li key={id}>
                    <button
                      type="button"
                      onClick={() => elegir(id)}
                      aria-current={seccion === id ? 'true' : undefined}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        seccion === id
                          ? 'bg-accent font-medium text-accent-foreground'
                          : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                      )}
                    >
                      <Icon size={15} className="shrink-0" />
                      {label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="min-w-0 flex-1 md:min-h-[60vh] md:border-l md:border-border md:pl-8">
          {seccion === 'apariencia' && <SeccionApariencia />}
          {seccion === 'usuarios' && <SeccionUsuarios usuarios={usuarios} usuarioActualId={usuarioActualId} />}
          {seccion === 'respaldo' && <SeccionRespaldo />}
        </div>
      </div>
    </div>
  );
}
