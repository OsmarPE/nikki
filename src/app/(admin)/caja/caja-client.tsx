'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { usePagination } from '@/hooks/use-pagination';
import { PaginationControls } from '@/components/ui/pagination-controls';
import {
  Banknote, CreditCard, ArrowRightLeft, TrendingUp,
  CheckCircle2, AlertCircle, AlertTriangle, Clock, Users, Hash,
  ChevronDown, ChevronRight, LockKeyhole,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Separator } from '@/components/ui/separator';
import { Button } from '@/components/ui/button';
import { CerrarCajaSheet } from '@/components/ui-custom/cerrar-caja-sheet';
import { Text } from '@/components/ui/text';
import { cn, contar, formatCurrency, formatDateTimeShort, formatTime, toLocalDateKey, todayLocal } from '@/lib/utils';
import type { SesionCajaDetalle } from '@/actions/caja';

// ─── Helpers ──────────────────────────────────────────────────────────────────

// mysql2 puede entregar DATETIME como Date o como string sin timezone
// ("YYYY-MM-DD HH:MM:SS"); normalizar ambos casos como UTC.
function toDate(v: Date | string): Date {
  return v instanceof Date ? v : new Date(String(v).replace(' ', 'T') + 'Z');
}

function duracion(apertura: Date | string, cierre: Date | string | null): string {
  const fin = cierre ? toDate(cierre) : new Date();
  const ms  = fin.getTime() - toDate(apertura).getTime();
  const h   = Math.floor(ms / 3_600_000);
  const m   = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** ¿Es del día de hoy en México? */
function esDeHoy(v: Date | string): boolean {
  return toLocalDateKey(v) === todayLocal();
}

/** La hora; si no fue hoy, con la fecha. */
const cuando = (v: Date | string) => esDeHoy(v) ? formatTime(v) : formatDateTimeShort(v);

const UMBRAL_ALERTA_HORAS = 12;

function horasAbiertas(apertura: Date | string): number {
  return (Date.now() - toDate(apertura).getTime()) / 3_600_000;
}

// ─── KPI Card ─────────────────────────────────────────────────────────────────
function KpiCard({
  icon: Icon, label, value, sub, highlight,
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  sub?: string;
  highlight?: boolean;
}) {
  return (
    <Card className="px-4 py-4">
      <div className="flex items-start justify-between">
        <div className="space-y-1 flex-1 min-w-0">
          <p className="text-[11px] text-muted-foreground">{label}</p>
          <p className={cn('text-xl font-bold tracking-tight truncate', highlight && 'text-green-700')}>
            {value}
          </p>
          {sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}
        </div>
        <div className="h-8 w-8 rounded-lg bg-muted flex items-center justify-center shrink-0 ml-2">
          <Icon size={14} className="text-muted-foreground" />
        </div>
      </div>
    </Card>
  );
}

// Anchos compartidos por la cabecera y las filas, para que cada dato quede bajo su título.
const COL_INGRESOS   = 'w-28';
const COL_DIFERENCIA = 'w-24';
const COL_ACCIONES   = 'w-24 shrink-0';

// ─── Fila expandible de sesión ────────────────────────────────────────────────
function FilaSesion({ s, conAcciones, onCerrar }: {
  s: SesionCajaDetalle;
  /** Alguna fila lleva botón: las demás dejan el hueco para no desalinear las columnas. */
  conAcciones: boolean;
  /** Solo administradores: abre el corte de esta caja. */
  onCerrar?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const abierta    = s.estado === 'abierta';
  const diferencia = Number(s.diferencia ?? 0);
  const vencida    = abierta && horasAbiertas(s.fecha_apertura) > UMBRAL_ALERTA_HORAS;

  return (
    <div className="border-b border-border/50 last:border-0">
      {/* Fila principal */}
      <div className="flex items-center">
      <button
        onClick={() => setOpen(v => !v)}
        className="flex-1 min-w-0 flex items-center gap-4 px-4 py-3 text-left hover:bg-muted/30 transition-colors"
      >
        {/* Estado */}
        <div className="shrink-0">
          {vencida ? (
            <div className="h-2 w-2 rounded-full bg-amber-500 ring-2 ring-amber-500/20 mt-0.5" />
          ) : abierta ? (
            <div className="h-2 w-2 rounded-full bg-green-500 ring-2 ring-green-500/20 mt-0.5" />
          ) : (
            <div className="h-2 w-2 rounded-full bg-zinc-300 mt-0.5" />
          )}
        </div>

        {/* Vendedor */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <p className="text-sm font-medium truncate">{s.usuario_nombre}</p>
            {vencida ? (
              <Badge variant="outline" className="text-[10px] h-4 px-1.5 shrink-0 text-amber-700 border-amber-300 gap-1">
                <AlertTriangle size={9} /> Sin cerrar
              </Badge>
            ) : (
              <Badge
                variant={abierta ? 'outline' : 'secondary'}
                className={cn('text-[10px] h-4 px-1.5 shrink-0', abierta && 'text-green-700 border-green-300')}
              >
                {abierta ? 'Abierta' : 'Cerrada'}
              </Badge>
            )}
          </div>
          <p className={cn('text-[11px] mt-0.5', vencida ? 'text-amber-700 font-medium' : 'text-muted-foreground')}>
            Apertura {cuando(s.fecha_apertura)}
            {s.fecha_cierre && ` · Cierre ${cuando(s.fecha_cierre)}`}
            {' · '}{duracion(s.fecha_apertura, s.fecha_cierre)}
            {vencida && ' · lleva demasiado tiempo abierta'}
          </p>
        </div>

        {/* Ventas */}
        <div className={cn('text-right shrink-0 hidden sm:block', COL_INGRESOS)}>
          <p className="text-sm font-semibold tabular-nums">{formatCurrency(Number(s.total_ventas))}</p>
          <p className="text-[11px] text-muted-foreground">{contar(s.num_transacciones, 'venta', 'ventas')}</p>
        </div>

        {/* Diferencia: hasta el corte no hay */}
        {abierta ? (
          <p className={cn('text-right shrink-0 hidden md:block text-[11px] text-muted-foreground', COL_DIFERENCIA)}>Sin corte</p>
        ) : (
          <div className={cn('text-right shrink-0 hidden md:block', COL_DIFERENCIA, diferencia < 0 ? 'text-red-600' : diferencia > 0 ? 'text-amber-600' : 'text-green-700')}>
            <p className="text-sm font-semibold tabular-nums">
              {diferencia === 0 ? '—' : (diferencia > 0 ? '+' : '') + formatCurrency(diferencia)}
            </p>
            <p className="text-[10px] opacity-70">diferencia</p>
          </div>
        )}

        {/* Chevron */}
        <div className="shrink-0 text-muted-foreground">
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </div>
      </button>
      {conAcciones && (
        <div className={cn(COL_ACCIONES, !(abierta && onCerrar) && 'hidden sm:block')}>
          {abierta && onCerrar && (
            <Button
              variant="outline" size="sm"
              aria-label={`Cerrar la caja de ${s.usuario_nombre}`} onClick={onCerrar}
            >
              <LockKeyhole size={13} /> Cerrar
            </Button>
          )}
        </div>
      )}
      </div>

      {/* Detalle expandido */}
      {open && (
        <div className="px-4 pb-4 pt-1 bg-muted/20">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            <div className="rounded-lg border border-border bg-background px-3 py-2.5">
              <p className="text-[10px] text-muted-foreground mb-1">Saldo inicial</p>
              <p className="text-sm font-semibold tabular-nums">{formatCurrency(Number(s.saldo_inicial))}</p>
            </div>
            <div className="rounded-lg border border-border bg-background px-3 py-2.5">
              <p className="text-[10px] text-muted-foreground mb-1 flex items-center gap-1">
                <Banknote size={10} /> Efectivo
              </p>
              <p className="text-sm font-semibold tabular-nums">{formatCurrency(Number(s.monto_efectivo))}</p>
            </div>
            <div className="rounded-lg border border-border bg-background px-3 py-2.5">
              <p className="text-[10px] text-muted-foreground mb-1 flex items-center gap-1">
                <ArrowRightLeft size={10} /> Transferencia
              </p>
              <p className="text-sm font-semibold tabular-nums">{formatCurrency(Number(s.monto_transferencia))}</p>
            </div>
            <div className="rounded-lg border border-border bg-background px-3 py-2.5">
              <p className="text-[10px] text-muted-foreground mb-1 flex items-center gap-1">
                <CreditCard size={10} /> Tarjeta
              </p>
              <p className="text-sm font-semibold tabular-nums">{formatCurrency(Number(s.monto_tarjeta))}</p>
            </div>
          </div>

          {!abierta && s.saldo_final_declarado != null && (
            <>
              <Separator className="mb-3" />
              <div className="flex items-center gap-6 text-sm flex-wrap">
                <div>
                  <span className="text-[11px] text-muted-foreground mr-1.5">Esperado en caja:</span>
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(Number(s.saldo_final_esperado))}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-muted-foreground mr-1.5">Declarado:</span>
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(Number(s.saldo_final_declarado))}
                  </span>
                </div>
                <div className={cn('font-semibold tabular-nums', diferencia < -1 ? 'text-red-600' : diferencia > 1 ? 'text-amber-600' : 'text-green-700')}>
                  {diferencia === 0
                    ? '✓ Sin diferencia'
                    : diferencia > 0
                    ? `↑ Sobrante ${formatCurrency(Math.abs(diferencia))}`
                    : `↓ Faltante ${formatCurrency(Math.abs(diferencia))}`
                  }
                </div>
              </div>
            </>
          )}

          <p className="text-[11px] text-muted-foreground mt-3">
            Apertura: {cuando(s.fecha_apertura)}
            {s.fecha_cierre && ` · Cierre: ${cuando(s.fecha_cierre)}`}
            {s.cerrada_por != null && Number(s.cerrada_por) !== Number(s.usuario_id) && ` · La cerró ${s.cerrada_por_nombre}`}
          </p>
        </div>
      )}
    </div>
  );
}

// ─── Componente principal ─────────────────────────────────────────────────────
interface Props {
  sesiones: SesionCajaDetalle[];
  resumen: Record<string, number | string> | null;
  usuarioActualId: number;
  esAdmin: boolean;
}

export default function CajaClient({ sesiones, resumen, usuarioActualId, esAdmin }: Props) {
  const router = useRouter();
  // Aquí y no en la fila: al cerrarse, la caja puede cambiar de pestaña y la fila se desmonta.
  const [cerrando, setCerrando] = useState<SesionCajaDetalle | null>(null);
  const [tab, setTab] = useState<'hoy' | 'historial'>('hoy');

  // "Hoy" incluye las cajas de otros días que siguen abiertas, para que se vean y se cierren.
  const enHoy     = (s: SesionCajaDetalle) => s.estado === 'abierta' || esDeHoy(s.fecha_apertura);
  const hoy       = sesiones.filter(enHoy);
  const historial = sesiones.filter(s => !enHoy(s));

  const lista = tab === 'hoy' ? hoy : historial;
  const { paged: mostradas, ...pag } = usePagination(lista, { pageSize: 15 });
  const conAcciones = esAdmin && mostradas.some(s => s.estado === 'abierta');

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <Text as="h2" variant="title">Control de caja</Text>
        <Text variant="description">Monitoreo de sesiones y flujo de efectivo</Text>
      </div>

      {/* KPIs del día */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          icon={TrendingUp}
          label="Ingresos del día"
          value={formatCurrency(Number(resumen?.ingresos_totales ?? 0))}
          sub={contar(resumen?.num_ventas, 'venta', 'ventas')}
          highlight
        />
        <KpiCard
          icon={Banknote}
          label="Total efectivo"
          value={formatCurrency(Number(resumen?.total_efectivo ?? 0))}
        />
        <KpiCard
          icon={ArrowRightLeft}
          label="Transferencias"
          value={formatCurrency(Number(resumen?.total_transferencia ?? 0))}
        />
        <KpiCard
          icon={CreditCard}
          label="Tarjeta"
          value={formatCurrency(Number(resumen?.total_tarjeta ?? 0))}
        />
      </div>


      {/* Tabla de sesiones con tabs */}
      <Card className="py-0 gap-0 overflow-hidden">
        {/* Header del card */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border/60">
          <div className="flex items-center gap-2">
            <Users size={14} className="text-muted-foreground" />
            <span className="text-sm font-medium">Sesiones de caja</span>
          </div>
          <Tabs value={tab} onValueChange={v => { setTab(v as 'hoy' | 'historial'); pag.reset(); }}>
            <TabsList className="h-7">
              <TabsTrigger value="hoy" className="text-xs h-6 px-2.5">
                Hoy
                {hoy.length > 0 && (
                  <span className="ml-1.5 inline-flex items-center justify-center rounded-full bg-primary text-primary-foreground text-[10px] font-bold min-w-[16px] h-3.5 px-1">
                    {hoy.length}
                  </span>
                )}
              </TabsTrigger>
              <TabsTrigger value="historial" className="text-xs h-6 px-2.5">
                Últimos 30 días
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {/* Cabecera de columnas */}
        <div className="flex items-center bg-muted/30 border-b border-border/40 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          <div className="flex-1 min-w-0 flex items-center gap-4 px-4 py-2">
            <span className="w-2 shrink-0" />
            <span className="flex-1">Vendedor</span>
            <span className={cn('text-right hidden sm:block', COL_INGRESOS)}>Ingresos</span>
            <span className={cn('text-right hidden md:block', COL_DIFERENCIA)}>Diferencia</span>
            <span className="w-3.5 shrink-0" />
          </div>
          {conAcciones && <span className={cn(COL_ACCIONES, 'hidden sm:block')} />}
        </div>

        {/* Filas */}
        <div>
          {mostradas.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-12 text-muted-foreground">
              {tab === 'hoy'
                ? <><Clock size={28} className="opacity-30" /><p className="text-sm">No hay sesiones de caja hoy</p></>
                : <><Hash size={28} className="opacity-30" /><p className="text-sm">Sin sesiones en los últimos 30 días</p></>
              }
            </div>
          ) : (
            mostradas.map(s => (
              <FilaSesion key={s.id} s={s} conAcciones={conAcciones} onCerrar={esAdmin ? () => setCerrando(s) : undefined} />
            ))
          )}
        </div>
        {pag.totalPages > 1 && (
          <div className="px-4 py-3 border-t border-border/40">
            <PaginationControls
              page={pag.page}
              totalPages={pag.totalPages}
              total={pag.total}
              pageSize={pag.pageSize}
              hasPrev={pag.hasPrev}
              hasNext={pag.hasNext}
              onPrev={pag.prev}
              onNext={pag.next}
            />
          </div>
        )}
      </Card>

      {cerrando && (
        <CerrarCajaSheet
          key={cerrando.id}
          open
          sesion={cerrando}
          deOtraPersona={Number(cerrando.usuario_id) !== usuarioActualId}
          onClose={() => setCerrando(null)}
          onCerrada={() => router.refresh()}
        />
      )}
    </div>
  );
}
