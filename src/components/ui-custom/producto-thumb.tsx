import { Package } from 'lucide-react';
import { FotoProducto } from '@/components/ui-custom/foto-producto';
import { cn } from '@/lib/utils';

// ─── Miniatura de producto con fallback si no hay imagen o falla al cargar ────
export function ProductoThumb({ src, alt, className }: { src: string | null; alt: string; className?: string }) {
  return (
    <FotoProducto
      src={src}
      alt={alt}
      className={cn('h-8 w-8 rounded-md object-cover bg-muted shrink-0', className)}
      respaldo={
        <div className={cn('h-8 w-8 rounded-md bg-muted flex items-center justify-center shrink-0', className)}>
          <Package size={14} className="text-muted-foreground" />
        </div>
      }
    />
  );
}
