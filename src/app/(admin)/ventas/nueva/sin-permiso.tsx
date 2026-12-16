import Link from 'next/link';

// Se muestra al entrar, no al confirmar: así nadie captura una venta que el servidor va a rechazar.
export function SinPermisoVender({ cambiarNota }: { cambiarNota: boolean }) {
  return (
    <div className="max-w-md mx-auto mt-16 rounded-xl border border-border bg-card px-5 py-6 text-center space-y-3">
      <p className="text-sm font-medium">
        {cambiarNota ? 'No tienes permiso para cambiar notas' : 'No tienes permiso para registrar ventas'}
      </p>
      <p className="text-sm text-muted-foreground">
        Pide a un administrador que te active <b>Ventas › {cambiarNota ? 'Editar' : 'Crear'}</b>.
        Después cierra sesión y vuelve a entrar.
      </p>
      <Link href="/ventas" className="inline-block text-sm font-medium underline underline-offset-2">
        Volver a ventas
      </Link>
    </div>
  );
}
