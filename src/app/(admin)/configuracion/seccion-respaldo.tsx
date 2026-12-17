'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PaginaAjustes, SeccionAjustes } from '@/components/ui-custom/seccion-ajustes';
import { todayLocal } from '@/lib/utils';

export default function SeccionRespaldo() {
  const [descargando, setDescargando] = useState(false);

  async function handleDescargarBackup() {
    setDescargando(true);
    try {
      const res = await fetch('/api/export/backup');
      if (!res.ok) { toast.error('Error al generar el respaldo.'); return; }
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href     = url;
      a.download = `backup-nikki-${todayLocal()}.sql`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Respaldo descargado.');
    } catch { toast.error('Error de red al generar el respaldo.'); }
    finally { setDescargando(false); }
  }

  return (
    <PaginaAjustes titulo="Respaldo" descripcion="Guarda una copia de la información de la tienda">
      <SeccionAjustes
        titulo="Base de datos"
        descripcion="Descarga un archivo .sql con la estructura y todos los datos actuales: productos, ventas, clientes, usuarios, etc."
      >
        <ul className="list-disc space-y-1 pl-4 text-sm text-muted-foreground">
          <li>Guárdalo en un lugar seguro: incluye información sensible, como las contraseñas cifradas de los usuarios.</li>
          <li>No incluye las fotos de los productos.</li>
        </ul>
        <Button size="sm" onClick={handleDescargarBackup} disabled={descargando}>
          <Download size={14} className="mr-1.5" />
          {descargando ? 'Generando…' : 'Descargar respaldo'}
        </Button>
      </SeccionAjustes>
    </PaginaAjustes>
  );
}
