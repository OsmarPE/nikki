/* eslint-disable @next/next/no-img-element -- fotos servidas por /nota/[token]/foto y logo estático */
import { FotoProducto } from '@/components/ui-custom/foto-producto';
import { cache } from 'react';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import localFont from 'next/font/local';
import { Download, Package } from 'lucide-react';
import { getVentaDetalle } from '@/lib/venta-detalle';
import { tokenNota, ventaIdDeToken } from '@/lib/nota-publica';
import { primerNombre, rutaNota, rutaPdfNota } from '@/lib/compartir-nota';
import { cn, formatCurrency, formatDateShort, formatTime } from '@/lib/utils';
import type { Venta } from '@/types';

// Página pública de una nota: lo que abre la clienta desde el enlace que le llega por
// WhatsApp. Sin sesión (ver PUBLIC_ROUTES en middleware.ts); solo con el token firmado.
// Siempre al día: un apartado muestra sus abonos y saldo actuales.
export const dynamic = 'force-dynamic';

const lora = localFont({
  src: [{ path: '../../(auth)/login/fonts/lora-latin.woff2', weight: '400 700', style: 'normal' }],
  display: 'swap',
});

const METODO: Record<string, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta' };

const cargarNota = cache(async (token: string): Promise<Venta | null> => {
  const id = ventaIdDeToken(token);
  return id ? getVentaDetalle(id) : null;
});

type Estado = 'apartado' | 'liquidada' | 'pagada' | 'cancelada' | 'cambiada';

function estadoNota(v: Venta): Estado {
  if (v.estado === 'cancelada') return v.sustituida_por ? 'cambiada' : 'cancelada';
  if (v.tipo_venta === 'credito') return Number(v.saldo_pendiente ?? 0) > 0 ? 'apartado' : 'liquidada';
  return 'pagada';
}

const CHIP: Record<Estado, { label: string; className: string }> = {
  apartado:  { label: 'Apartado',    className: 'bg-amber-50 text-amber-700' },
  liquidada: { label: 'Liquidada',   className: 'bg-green-50 text-green-700' },
  pagada:    { label: 'Pagada',      className: 'bg-green-50 text-green-700' },
  cancelada: { label: 'Cancelada',   className: 'bg-red-50 text-red-700' },
  cambiada:  { label: 'Reemplazada', className: 'bg-zinc-100 text-zinc-600' },
};

function descripcion(v: Venta): string {
  const total = formatCurrency(Number(v.total));
  switch (estadoNota(v)) {
    case 'apartado':  return `Total ${total} · Te falta pagar ${formatCurrency(Number(v.saldo_pendiente))}`;
    case 'liquidada': return `Total ${total} · Liquidada`;
    case 'pagada':    return `Total ${total} · Pagada`;
    case 'cancelada': return 'Esta nota fue cancelada';
    case 'cambiada':  return 'Esta nota fue reemplazada por una nueva';
  }
}

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const venta = await cargarNota(token);
  const robots = { index: false, follow: false };
  if (!venta) return { title: 'Nota no encontrada', robots };

  // Dominio real (para la vista previa de WhatsApp, que necesita URLs absolutas).
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host');
  const proto = (h.get('x-forwarded-proto') ?? 'https').split(',')[0].trim();
  const title = `Tu nota de Nikky · ${venta.folio}`;
  const description = descripcion(venta);
  return {
    title, description, robots,
    ...(host ? { metadataBase: new URL(`${proto}://${host}`) } : {}),
    openGraph: { title, description, siteName: 'Nikky', type: 'website', images: [{ url: '/login/logo-nb.png' }] },
  };
}

// Logo "NB" (mismo recorte que el login).
function Logo() {
  return (
    <div className="flex items-center gap-3">
      <div className="relative h-[34px] w-[37px] overflow-hidden">
        <img src="/login/logo-nb.png" alt="Nikky"
          className="absolute max-w-none h-[254.42%] w-[237.24%] left-[-69.48%] top-[-63.03%]" />
      </div>
      <span className="text-xs font-semibold tracking-[2.4px] text-[#855c80]">NIKKY</span>
    </div>
  );
}

function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <section className={cn('rounded-2xl border border-[#ebe6ec] bg-white p-4', className)}>{children}</section>;
}

function Fila({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 text-[13px]">
      <span className="text-[#6f6a72]">{k}</span>
      <span className="text-right">{v}</span>
    </div>
  );
}

export default async function NotaPublicaPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const venta = await cargarNota(token);
  if (!venta) notFound();

  const estado      = estadoNota(venta);
  const esCredito   = venta.tipo_venta === 'credito';
  const total       = Number(venta.total);
  const saldo       = esCredito ? Math.max(0, Number(venta.saldo_pendiente ?? 0)) : 0;
  const abonado     = esCredito ? total - saldo : total;
  const avance      = total > 0 ? Math.min(100, Math.round((abonado / total) * 100)) : 0;
  const detalles    = venta.detalles ?? [];
  const abonos      = venta.abonos ?? [];
  const nombre      = primerNombre(venta.cliente_nombre);
  const descPromo   = detalles.reduce((s, d) => s + Number(d.descuento_aplicado ?? 0), 0);
  const descGlobal  = Number(venta.descuento_monto ?? 0);
  const activa      = estado === 'apartado' || estado === 'liquidada' || estado === 'pagada';

  return (
    <main className="min-h-dvh bg-white px-4 py-6 text-[#1c1a1d]">
      <div className="mx-auto max-w-md space-y-3">
        <div className="mb-5"><Logo /></div>

        <div className="mb-4">
          <h1 className={cn(lora.className, 'text-[22px] font-semibold')}>{nombre ? `Hola, ${nombre}` : 'Hola'}</h1>
          <p className="text-[13px] text-[#6f6a72]">Esta es tu nota de compra.</p>
        </div>

        {estado === 'cambiada' && (
          <Card className="border-zinc-200 bg-zinc-50">
            <p className="text-sm">Esta nota se cambió por una nueva con tus productos actualizados.</p>
            {venta.sustituida_por && (
              <a href={rutaNota(tokenNota(venta.sustituida_por))}
                className="mt-2 inline-block text-sm font-semibold text-[#855c80] underline underline-offset-2">
                Ver tu nota nueva
              </a>
            )}
          </Card>
        )}
        {estado === 'cancelada' && (
          <Card className="border-red-200 bg-red-50 text-red-800">
            <p className="text-sm">Esta nota fue cancelada{venta.cancelada_at ? ` el ${formatDateShort(venta.cancelada_at)}` : ''}.</p>
          </Card>
        )}

        <Card className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono text-xs text-[#6f6a72]">{venta.folio}</span>
            <span className={cn('rounded-full px-2.5 py-1 text-[11.5px] font-semibold', CHIP[estado].className)}>
              {CHIP[estado].label}
            </span>
          </div>
          <Fila k="Fecha" v={`${formatDateShort(venta.creado_at)}, ${formatTime(venta.creado_at)}`} />
          {venta.usuario_nombre && <Fila k="Te atendió" v={venta.usuario_nombre} />}
          {!esCredito && venta.metodo_pago && <Fila k="Pagaste con" v={METODO[venta.metodo_pago] ?? venta.metodo_pago} />}
        </Card>

        {estado === 'apartado' && (
          <Card className="border-transparent bg-[#855c80] text-white">
            <p className="text-[12.5px] text-white/75">Te falta pagar</p>
            <p className="mb-2.5 mt-0.5 text-[30px] font-bold tracking-tight">{formatCurrency(saldo)}</p>
            <div className="h-2 overflow-hidden rounded-full bg-white/25">
              <div className="h-full rounded-full bg-white" style={{ width: `${avance}%` }} />
            </div>
            <p className="mt-2 text-xs text-white/85">Llevas {formatCurrency(abonado)} de {formatCurrency(total)}</p>
          </Card>
        )}
        {estado === 'liquidada' && (
          <Card className="border-green-200 bg-green-50 text-green-800">
            <p className="text-sm font-semibold">¡Tu apartado está liquidado!</p>
            <p className="text-xs">Pagaste {formatCurrency(total)} en total.</p>
          </Card>
        )}

        <Card>
          <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-[.8px] text-[#6f6a72]">Productos</p>
          <div className="space-y-2.5">
            {detalles.map(d => {
              const img = d.producto_imagen_url;
              const src = img?.startsWith('/uploads/') ? `${rutaNota(token)}/foto/${d.producto_id}`
                : img?.startsWith('http') ? img : null;
              return (
                <div key={d.id} className="flex items-center gap-3">
                  <FotoProducto
                    src={src} alt="" className="h-12 w-12 shrink-0 rounded-[10px] object-cover"
                    respaldo={
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] bg-[#f4edf3]">
                        <Package size={18} className="text-[#855c80]/60" />
                      </div>
                    }
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{d.producto_nombre}</p>
                    <p className="text-xs text-[#6f6a72]">{d.cantidad} {Number(d.cantidad) === 1 ? 'pieza' : 'piezas'}</p>
                  </div>
                  <p className="ml-auto shrink-0 text-sm font-semibold tabular-nums">{formatCurrency(Number(d.subtotal))}</p>
                </div>
              );
            })}
          </div>
          <div className="mt-3 space-y-1 border-t border-[#ebe6ec] pt-2.5">
            {descPromo > 0 && <Fila k="Descuento promoción" v={<span className="text-green-700">−{formatCurrency(descPromo)}</span>} />}
            {descGlobal > 0 && (
              <Fila k={`Descuento (${venta.descuento_porcentaje}%)`} v={<span className="text-green-700">−{formatCurrency(descGlobal)}</span>} />
            )}
            <div className="flex items-center justify-between text-[15px] font-bold">
              <span>Total</span><span className="tabular-nums">{formatCurrency(total)}</span>
            </div>
          </div>
        </Card>

        {esCredito && abonos.length > 0 && (
          <Card>
            <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-[.8px] text-[#6f6a72]">Tus abonos</p>
            <div className="space-y-2">
              {abonos.map(a => {
                const devolucion = a.tipo === 'devolucion';
                return (
                  <div key={a.id} className="flex items-center justify-between text-[13px]">
                    <span>
                      {devolucion ? `Devolución · ${METODO[a.metodo_pago] ?? a.metodo_pago}` : (METODO[a.metodo_pago] ?? a.metodo_pago)}
                      <span className="block text-[11.5px] text-[#6f6a72]">{formatDateShort(a.creado_at)}, {formatTime(a.creado_at)}</span>
                    </span>
                    <b className={cn('tabular-nums', devolucion && 'text-red-600')}>{formatCurrency(Number(a.monto))}</b>
                  </div>
                );
              })}
            </div>
          </Card>
        )}

        <a href={rutaPdfNota(token)}
          className="mt-1.5 flex w-full items-center justify-center gap-2 rounded-xl bg-[#92678e] px-4 py-3.5 text-[15px] font-semibold text-white active:opacity-90">
          <Download size={17} />
          Descargar nota en PDF
        </a>
        {estado === 'apartado' && (
          <p className="text-center text-[11.5px] text-[#6f6a72]">Esta página se actualiza sola cada vez que abonas.</p>
        )}

        {activa && (
          <div className="pt-4 text-center">
            <p className={cn(lora.className, 'text-[15px] text-[#855c80]')}>¡Gracias por tu compra!</p>
            <p className="text-[11.5px] text-[#6f6a72]">Nikky</p>
          </div>
        )}
      </div>
    </main>
  );
}
