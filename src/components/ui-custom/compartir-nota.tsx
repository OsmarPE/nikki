'use client';

import { useEffect, useState } from 'react';
import { FileText, MessageCircle, Send, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { enlaceWhatsApp, mensajeNota, primerNombre, rutaNota, rutaPdfNota, telefonoWhatsApp } from '@/lib/compartir-nota';

// Botones para mandarle la nota a la clienta: "Enviar por WhatsApp" (abre su chat con el
// mensaje y el enlace a la página de la nota) y "Compartir", un menú con dos opciones: copiar
// el enlace del PDF, o compartir la nota con el menú del dispositivo (si el navegador no lo
// tiene, copia el enlace de la nota). Toda copia se confirma con una palomita en el botón.
// El token lo calcula el servidor (lib/nota-publica.ts).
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

  // Número de copias hechas; 0 = sin palomita. Cambia en cada copia para reiniciar la animación.
  const [copias, setCopias] = useState(0);
  useEffect(() => {
    if (copias === 0) return;
    const t = setTimeout(() => setCopias(0), 2000);
    return () => clearTimeout(t);
  }, [copias]);

  function confirmarCopia(aviso: string) {
    setCopias(n => n + 1);
    toast.success(aviso);
  }

  function enviar() {
    const url = window.location.origin + rutaNota(token);
    window.open(enlaceWhatsApp(telefono, mensajeNota({ clienteNombre, url, esApartado })), '_blank', 'noopener');
  }

  function copiarPdf() {
    return copiar(window.location.origin + rutaPdfNota(token), 'Enlace del PDF copiado.');
  }

  async function compartir() {
    const url = window.location.origin + rutaNota(token);
    if (navigator.share) {
      try {
        // El mensaje ya trae el enlace; mandarlo también en `url` lo duplicaría.
        await navigator.share({ title: 'Nota de Nikky', text: mensajeNota({ clienteNombre, url, esApartado }) });
        return;
      } catch (e) {
        if (e instanceof Error && e.name === 'AbortError') return; // cerró el menú sin compartir
      }
    }
    await copiar(url, 'Enlace de la nota copiado.');
  }

  async function copiar(url: string, aviso: string) {
    try {
      await navigator.clipboard.writeText(url);
      confirmarCopia(aviso);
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
      if (ok) confirmarCopia(aviso);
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
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button type="button" variant="outline" className={cn('gap-1.5', botonClassName)} />}>
          {copias > 0 ? (
            <svg
              key={copias} width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
              className="palomita text-green-600"
            >
              <path d="M4 12l5 5L20 6" pathLength={1} />
            </svg>
          ) : (
            <Share2 size={14} />
          )}
          Compartir
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto">
          <DropdownMenuItem onClick={copiarPdf}>
            <FileText /> Copiar enlace del PDF
          </DropdownMenuItem>
          <DropdownMenuItem onClick={compartir}>
            <Send /> Compartir nota
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
