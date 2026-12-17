import { Text } from '@/components/ui/text';

// Página de Configuración: título, descripción y secciones separadas por líneas finas.
export function PaginaAjustes({ titulo, descripcion, accion, children }: {
  titulo: string;
  descripcion: string;
  accion?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto max-w-3xl">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-6">
        <div>
          <Text as="h2" variant="title">{titulo}</Text>
          <Text variant="description">{descripcion}</Text>
        </div>
        {accion}
      </div>
      <div className="divide-y divide-border">{children}</div>
    </div>
  );
}

export function SeccionAjustes({ titulo, descripcion, children }: {
  titulo: string;
  descripcion: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-4 py-6">
      <div>
        <h3 className="text-sm font-medium">{titulo}</h3>
        <p className="text-sm text-muted-foreground">{descripcion}</p>
      </div>
      {children}
    </section>
  );
}
