// Contenido de una sección de Configuración: título, descripción y bloques separados por líneas finas.
export function PaginaAjustes({ titulo, descripcion, accion, children }: {
  titulo: string;
  descripcion: string;
  accion?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="max-w-4xl">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-5">
        <div>
          <h3 className="text-base font-semibold">{titulo}</h3>
          <p className="text-sm text-muted-foreground">{descripcion}</p>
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
        <h4 className="text-sm font-medium">{titulo}</h4>
        <p className="text-sm text-muted-foreground">{descripcion}</p>
      </div>
      {children}
    </section>
  );
}
