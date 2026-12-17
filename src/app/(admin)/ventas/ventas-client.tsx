'use client';

import { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { ColumnDef } from '@tanstack/react-table';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { DataTable } from '@/components/ui/data-table';
import { FacetedFilter } from '@/components/ui/combobox';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Text } from '@/components/ui/text';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn, formatCurrency, formatDateShort, formatDateTimeShort, formatTime, todayLocal } from '@/lib/utils';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Banknote, CreditCard, ArrowRightLeft, Wallet, X, PlusCircle, CalendarIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Venta } from '@/types';
import { PaginacionLista } from '@/components/ui-custom/paginacion-lista';
import { useFiltrosUrl } from '@/hooks/use-filtros-url';
import { POR_PAGINA, type Pagina } from '@/lib/pagina';
import { ESTADOS, METODOS, urlVentas, type FiltrosVentas } from '@/lib/ventas-filtros';
import {
  estadoPago, fechaFila, montoFila, ultimaActividad, type AbonoListado, type EstadoPago, type MovimientoDia,
} from '@/lib/ventas-lista';

const METODO_LABELS: Record<string, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  tarjeta: 'Tarjeta',
};

const METODO_ICONS: Record<string, React.ReactNode> = {
  efectivo:      <Banknote size={13} />,
  transferencia: <ArrowRightLeft size={13} />,
  tarjeta:       <CreditCard size={13} />,
};

const ESTADO_LABELS: Record<EstadoPago, string> = {
  pagada: 'Pagada',
  parcial: 'Parcial',
  pendiente: 'Pendiente',
  cancelada: 'Cancelada',
};

const ESTADO_CLASSES: Record<EstadoPago, string> = {
  pagada:    'bg-green-50 text-green-700 border-green-200',
  parcial:   'bg-amber-50 text-amber-700 border-amber-200',
  pendiente: 'bg-red-50 text-red-700 border-red-200',
  cancelada: 'bg-zinc-100 text-zinc-500 border-zinc-200',
};

function buildColumns(router: ReturnType<typeof useRouter>): ColumnDef<Venta>[] {
  return [
  {
    accessorKey: 'folio',
    header: 'Folio',
    cell: ({ row }) => (
      <button
        onClick={() => router.push(`/ventas/${row.original.id}`)}
        className="font-mono text-xs font-semibold hover:text-primary hover:underline underline-offset-2 transition-colors"
      >
        {row.original.folio}
      </button>
    ),
  },
  {
    accessorKey: 'cliente_nombre',
    header: 'Cliente',
    cell: ({ row }) =>
      row.original.cliente_nombre ?? (
        <span className="text-muted-foreground italic text-xs">Público general</span>
      ),
  },
  {
    accessorKey: 'usuario_nombre',
    header: 'Vendedor',
    cell: ({ row }) => <span className="text-muted-foreground text-sm">{row.original.usuario_nombre}</span>,
  },
  {
    accessorKey: 'metodo_pago',
    header: 'Método',
    cell: ({ row }) =>
      row.original.tipo_venta === 'credito' ? (
        <Badge variant="secondary" className="gap-1.5 font-normal">
          <Wallet size={13} />
          Crédito
        </Badge>
      ) : (
        <Badge variant="secondary" className="gap-1.5 font-normal">
          {row.original.metodo_pago && METODO_ICONS[row.original.metodo_pago]}
          {row.original.metodo_pago ? METODO_LABELS[row.original.metodo_pago] : '—'}
        </Badge>
      ),
  },
  {
    id: 'estado_pago',
    header: 'Estado',
    cell: ({ row }) => {
      const estado = estadoPago(row.original);
      return (
        <Badge variant="outline" className={cn('font-normal', ESTADO_CLASSES[estado])}>
          {/* Cancelada para cambiarle productos: hay una nota nueva que la reemplaza. */}
          {estado === 'cancelada' && row.original.sustituida_por ? 'Cambiada' : ESTADO_LABELS[estado]}
        </Badge>
      );
    },
  },
  {
    // Contado: el total de la venta. Apartado: lo abonado el día de su último abono.
    id: 'total',
    accessorFn: montoFila,
    header: 'Venta o abono',
    cell: ({ row }) => row.original.estado === 'cancelada' ? (
      // Nota cancelada: no cuenta como venta; se ve su total tachado.
      <span className="tabular-nums text-muted-foreground line-through">{formatCurrency(Number(row.original.total))}</span>
    ) : (
      <div className="tabular-nums">
        <span className="font-semibold">{formatCurrency(montoFila(row.original))}</span>
        {row.original.tipo_venta === 'credito' && (
          <p className="text-[11px] text-muted-foreground">de {formatCurrency(Number(row.original.total))}</p>
        )}
      </div>
    ),
  },
  {
    // La fecha más reciente entre la venta y su último abono (misma que usa el orden de la lista).
    id: 'fecha',
    accessorFn: ultimaActividad,
    header: 'Fecha de venta o abono',
    cell: ({ row }) => {
      const v = row.original;
      // Apartado con abonos: la fecha es la de su último abono (ultimo_abono). Si no, la de la venta.
      const fecha = fechaFila(v);
      return <span className="text-muted-foreground text-sm whitespace-nowrap">{formatDateShort(fecha)}</span>;
    },
  },
  {
    id: 'acciones',
    header: '',
    cell: ({ row }) => (
      <div className="flex items-center justify-end gap-1.5">
        <button
          onClick={() => router.push(`/ventas/${row.original.id}`)}
          className="inline-flex items-center px-2.5 py-1 text-xs rounded-md hover:bg-muted transition-colors font-medium text-muted-foreground hover:text-foreground"
        >
          Ver detalle
        </button>
        <a
          href={`/api/pdf/${row.original.id}`}
          target="_blank"
          className="inline-flex items-center px-2.5 py-1 text-xs border rounded-md hover:bg-muted transition-colors font-medium"
        >
          PDF
        </a>
      </div>
    ),
  },
  ];
}

// ─── Columnas de abonos: cada abono aparece en el día en que se cobró ─────────
function buildAbonoColumns(router: ReturnType<typeof useRouter>): ColumnDef<AbonoListado>[] {
  return [
    {
      accessorKey: 'creado_at',
      header: 'Cobrado el',
      cell: ({ row }) => <span className="text-sm">{formatDateTimeShort(row.original.creado_at)}</span>,
    },
    {
      accessorKey: 'folio',
      header: 'Folio',
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <button
            onClick={() => router.push(`/ventas/${row.original.venta_id}`)}
            className="font-mono text-xs font-semibold hover:text-primary hover:underline underline-offset-2 transition-colors"
          >
            {row.original.folio}
          </button>
          {row.original.venta_cancelada && (
            <Badge variant="outline" className={cn('font-normal', ESTADO_CLASSES.cancelada)}>Nota cancelada</Badge>
          )}
        </div>
      ),
    },
    {
      accessorKey: 'cliente_nombre',
      header: 'Cliente',
      cell: ({ row }) => row.original.cliente_nombre ?? <span className="text-muted-foreground">—</span>,
    },
    {
      accessorKey: 'metodo_pago',
      header: 'Método',
      cell: ({ row }) => (
        <Badge variant="secondary" className="gap-1.5 font-normal">
          {METODO_ICONS[row.original.metodo_pago]}
          {METODO_LABELS[row.original.metodo_pago]}
        </Badge>
      ),
    },
    {
      accessorKey: 'usuario_nombre',
      header: 'Cobró',
      cell: ({ row }) => <span className="text-muted-foreground text-sm">{row.original.usuario_nombre ?? '—'}</span>,
    },
    {
      accessorKey: 'monto',
      header: 'Monto',
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <span className={cn('font-semibold tabular-nums', row.original.tipo === 'devolucion' && 'text-red-600')}>
            {formatCurrency(row.original.monto)}
          </span>
          {row.original.tipo === 'devolucion' && (
            <Badge variant="outline" className={cn('font-normal', ESTADO_CLASSES.pendiente)}>Devolución</Badge>
          )}
          {row.original.liquidacion && (
            <Badge variant="outline" className={cn('font-normal', ESTADO_CLASSES.pagada)}>Liquidación</Badge>
          )}
        </div>
      ),
    },
    {
      accessorKey: 'venta_creado_at',
      header: 'Venta del',
      cell: ({ row }) => <span className="text-muted-foreground text-sm">{formatDateShort(row.original.venta_creado_at)}</span>,
    },
  ];
}

// ─── Tabla del día: lo que entró en un día concreto ───────────────────────────
// Una sola columna de importe = dinero cobrado ese día, así el total es lo que
// se ganó en el día (cuadra con el corte de caja):
//   · venta de contado      → su total
//   · abono / liquidación   → su monto
//   · apartado hecho ese día → aparece una vez, con su anticipo (o $0 si no dejó)
function TablaDia({ movimientos, onVerVenta }: { movimientos: MovimientoDia[]; onVerVenta: (id: number) => void }) {
  const total = movimientos.reduce((s, m) => s + m.importe, 0);
  return (
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-20">Hora</TableHead>
            <TableHead>Concepto</TableHead>
            <TableHead>Folio</TableHead>
            <TableHead>Cliente</TableHead>
            <TableHead>Método</TableHead>
            <TableHead className="text-right">Importe</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {movimientos.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className="h-24 text-center text-zinc-400 text-sm">
                Sin ventas ni abonos este día.
              </TableCell>
            </TableRow>
          ) : movimientos.map(m => (
            <TableRow key={m.key}>
              <TableCell className="text-muted-foreground text-sm tabular-nums">{formatTime(m.hora)}</TableCell>
              <TableCell className="text-sm">{m.concepto}</TableCell>
              <TableCell>
                <button
                  onClick={() => onVerVenta(m.ventaId)}
                  className="font-mono text-xs font-semibold hover:text-primary hover:underline underline-offset-2 transition-colors"
                >
                  {m.folio}
                </button>
              </TableCell>
              <TableCell className="text-sm">
                {m.cliente ?? <span className="text-muted-foreground italic text-xs">Público general</span>}
              </TableCell>
              <TableCell className="text-sm text-muted-foreground">{m.metodo ? METODO_LABELS[m.metodo] : '—'}</TableCell>
              <TableCell className={cn('text-right font-medium tabular-nums', m.importe < 0 && 'text-red-600')}>
                {formatCurrency(m.importe)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell colSpan={5} className="font-semibold">
              Total del día
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                {movimientos.length} {movimientos.length === 1 ? 'movimiento' : 'movimientos'}
              </span>
            </TableCell>
            <TableCell className="text-right font-bold tabular-nums text-green-700">{formatCurrency(total)}</TableCell>
          </TableRow>
        </TableFooter>
      </Table>
    </div>
  );
}

const METODO_OPTIONS = Object.entries(METODO_LABELS).map(([value, label]) => ({
  value,
  label,
  icon: METODO_ICONS[value],
}));

const ESTADO_OPTIONS = (Object.entries(ESTADO_LABELS) as [EstadoPago, string][]).map(([value, label]) => ({
  value,
  label,
}));

export type DatosVentas =
  | { tipo: 'ventas'; lista: Pagina<Venta>; conteos: { metodos: Record<string, number>; estados: Record<string, number> } }
  | { tipo: 'abonos'; lista: Pagina<AbonoListado> }
  | { tipo: 'dia'; movimientos: MovimientoDia[] };

export default function VentasClient({ filtros: actuales, datos, puedeVender }: {
  filtros: FiltrosVentas; datos: DatosVentas; puedeVender: boolean;
}) {
  const router = useRouter();
  const columns = useMemo(() => buildColumns(router), [router]);
  const abonoColumns = useMemo(() => buildAbonoColumns(router), [router]);
  const { filtros, cambiar, cargando } = useFiltrosUrl(actuales, urlVentas);
  const { busqueda, fecha, vista } = filtros;
  const [calendarOpen, setCalendarOpen] = useState(false);
  const fechaSeleccionada = fecha ? new Date(`${fecha}T00:00:00`) : undefined;

  const conteos = datos.tipo === 'ventas' ? datos.conteos : null;
  const metodosConConteo = METODO_OPTIONS.map(o => ({ ...o, count: conteos ? conteos.metodos[o.value] ?? 0 : undefined }));
  const estadosConConteo = ESTADO_OPTIONS.map(o => ({ ...o, count: conteos ? conteos.estados[o.value] ?? 0 : undefined }));

  const hayFiltros = busqueda || filtros.metodos.length > 0 || filtros.estados.length > 0 || fecha;
  const total = datos.tipo === 'dia' ? null : datos.lista.total;

  return (
    <div className="space-y-5">
      <div>
        <Text as="h2" variant="title">Historial de ventas</Text>
        <Text variant="description">Registro de ventas</Text>
      </div>
      {puedeVender && (
        <Button variant="outline" onClick={() => router.push('/ventas/nueva')}>
          <PlusCircle size={13} />
          Nueva venta
        </Button>
      )}

      {/* Barra de filtros */}
      <div className="flex items-center gap-2 flex-wrap">
        <Input
          placeholder="Buscar folio, cliente o vendedor…"
          value={busqueda}
          onChange={e => cambiar({ busqueda: e.target.value }, 300)}
          className="h-8 w-64 text-sm"
        />

        <FacetedFilter
          title="Método de pago"
          options={metodosConConteo}
          selected={new Set(filtros.metodos)}
          onSelectionChange={s => cambiar({ metodos: METODOS.filter(m => s.has(m)) })}
        />

        {vista === 'ventas' && !fecha && (
          <FacetedFilter
            title="Estado de pago"
            options={estadosConConteo}
            selected={new Set(filtros.estados)}
            onSelectionChange={s => cambiar({ estados: ESTADOS.filter(e => s.has(e)) })}
          />
        )}

        {/* Acceso rápido al día de hoy (vuelve a tocarlo para quitar el filtro) */}
        <Button
          variant="outline"
          size="sm"
          aria-pressed={fecha === todayLocal()}
          onClick={() => cambiar({ fecha: fecha === todayLocal() ? '' : todayLocal() })}
          className={cn('h-8 text-sm font-normal', fecha === todayLocal() && 'border-primary/40 bg-primary/5 font-medium')}
        >
          Hoy
        </Button>

        <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
          <PopoverTrigger
            render={
              <Button
                variant="outline"
                size="sm"
                className={cn('h-8 text-sm font-normal justify-start', !fecha && 'text-muted-foreground')}
              />
            }
          >
            <CalendarIcon size={13} />
            {fecha ? format(fechaSeleccionada!, "d 'de' MMMM, yyyy", { locale: es }) : 'Filtrar por fecha'}
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0">
            <Calendar
              mode="single"
              locale={es}
              selected={fechaSeleccionada}
              onSelect={date => {
                cambiar({ fecha: date ? format(date, 'yyyy-MM-dd') : '' });
                setCalendarOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>

        {hayFiltros && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => cambiar({ busqueda: '', metodos: [], estados: [], fecha: '' })}
            className="h-8 px-2 text-muted-foreground hover:text-foreground gap-1.5"
          >
            <X size={13} />
            Limpiar
          </Button>
        )}

        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          {datos.tipo === 'ventas' && `${total} ${total === 1 ? 'venta' : 'ventas'}`}
          {datos.tipo === 'abonos' && `${total} ${total === 1 ? 'abono' : 'abonos'}`}
        </span>
      </div>

      <div aria-busy={cargando} className={cn('space-y-5 transition-opacity', cargando && 'opacity-60')}>
      {datos.tipo === 'dia' ? (
        <TablaDia movimientos={datos.movimientos} onVerVenta={id => router.push(`/ventas/${id}`)} />
      ) : (
      <>
      <Tabs value={vista} onValueChange={v => cambiar({ vista: v as FiltrosVentas['vista'] })}>
        <TabsList>
          <TabsTrigger value="ventas">Ventas</TabsTrigger>
          <TabsTrigger value="abonos">Abonos y liquidaciones</TabsTrigger>
        </TabsList>
      </Tabs>

      {datos.tipo === 'ventas' ? (
        <DataTable
          columns={columns}
          data={datos.lista.items}
          emptyMessage="Sin ventas."
          pageSize={POR_PAGINA}
        />
      ) : (
        <DataTable
          columns={abonoColumns}
          data={datos.lista.items}
          emptyMessage="Sin abonos."
          pageSize={POR_PAGINA}
        />
      )}
      <PaginacionLista lista={datos.lista} onPagina={pagina => cambiar({ pagina })} />
      </>
      )}
      </div>
    </div>
  );
}
