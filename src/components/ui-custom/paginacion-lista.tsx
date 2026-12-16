import { PaginationControls } from '@/components/ui/pagination-controls';
import { POR_PAGINA, type Pagina } from '@/lib/pagina';

/** Anterior / Siguiente de una lista paginada en el servidor. */
export function PaginacionLista({ lista, onPagina }: {
  lista: Pagina<unknown>;
  onPagina: (pagina: number) => void;
}) {
  const totalPages = Math.ceil(lista.total / POR_PAGINA);
  return (
    <PaginationControls
      page={lista.pagina} totalPages={totalPages} total={lista.total} pageSize={POR_PAGINA}
      hasPrev={lista.pagina > 0} hasNext={lista.pagina < totalPages - 1}
      onPrev={() => onPagina(lista.pagina - 1)} onNext={() => onPagina(lista.pagina + 1)}
    />
  );
}
