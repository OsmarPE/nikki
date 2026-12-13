'use client';

import { Link2, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { enlaceWhatsApp, mensajeNota, primerNombre, rutaNota, rutaPdfNota, telefonoWhatsApp } from '@/lib/compartir-nota';

// Botones para mandarle la nota a la clienta: "Enviar por WhatsApp" (abre su chat con el
// mensaje y el enlace a la página de la nota) y "Copiar enlace del PDF" (por si se quiere
// pegar en otro lado). El token lo calcula el servidor (lib/nota-publica.ts).
export function CompartirNota({
  token, clienteNombre, telefono, esApartado, className, botonClassName,
}: {
  token: string;
  clienteNombre?: string | null;
  telefono?: string | null;
  esApartado: boolean;
  className?: string;
  botonClassName?: string;
}) {
  const tieneTelefono = telefonoWhatsApp(telefono) !== null;
  const nombre = primerNombre(clienteNombre);

  function enviar() {
    const url = window.location.origin + rutaNota(token);
    window.open(enlaceWhatsApp(telefono, mensajeNota({ clienteNombre, url, esApartado })), '_blank', 'noopener');
  }

  async function copiar() {
    const url = window.location.origin + rutaPdfNota(token);
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Enlace del PDF copiado.');
    } catch {
      // Navegadores sin acceso al portapapeles: copia con un campo temporal.
      const campo = document.createElement('textarea');
      campo.value = url;
      campo.setAttribute('readonly', '');
      campo.style.position = 'fixed';
      campo.style.opacity = '0';
      document.body.appendChild(campo);
      campo.select();
      const ok = document.execCommand('copy');
      campo.remove();
      if (ok) toast.success('Enlace del PDF copiado.');
      else toast.error(`No se pudo copiar. Enlace: ${url}`);
    }
  }

  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      <Button
        type="button"
        variant="outline"
        onClick={enviar}
        title={tieneTelefono
          ? `Abre el chat de ${nombre ?? 'la clienta'} con la nota`
          : 'Sin teléfono: WhatsApp te pedirá elegir el contacto'}
        className={cn('gap-1.5 border-green-300 text-green-700 hover:bg-green-50 hover:text-green-800', botonClassName)}
      >
        <MessageCircle size={14} />
        Enviar por WhatsApp
      </Button>
      <Button type="button" variant="outline" onClick={copiar} className={cn('gap-1.5', botonClassName)}>
        <Link2 size={14} />
        Copiar enlace del PDF
      </Button>
    </div>
  );
}
