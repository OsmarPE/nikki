'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import {
  ArrowLeft, FileDown, User, Store,
  CreditCard, Banknote, ArrowRightLeft,
  Package, Receipt, Wallet, Plus, X, Vault, Ban, Replace, Info,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Textarea } from '@/components/ui/textarea';
import { cn, formatCurrency, formatDateLong, formatDateShort, formatTime } from '@/lib/utils';
import { registrarAbono, cancelarVenta } from '@/actions/ventas';
import { CompartirNota } from '@/components/ui-custom/compartir-nota';
import { primerNombre } from '@/lib/compartir-nota';
import { getSesionAbierta, abrirCaja } from '@/actions/caja';
import { nuevaClaveOperacion } from '@/lib/clave-operacion';
import { zodResolver, abonoSchema, type AbonoFormValues } from '@/lib/validations';
import type { Venta } from '@/types';

const METODO_LABEL: Record<string, string> = {
  efectivo:      'Efectivo',
  transferencia: 'Transferencia',
  tarjeta:       'Tarjeta',
};
const METODO_ICON: Record<string, React.ReactNode> = {
  efectivo:      <Banknote size={13} />,
  transferencia: <ArrowRightLeft size={13} />,
  tarjeta:       <CreditCard size={13} />,
};



// ─── Stat card ────────────────────────────────────────────────────────────────
function StatCard({
  icon: Icon, label, value, sub,
}: {
  icon: React.ElementType;
  label: string;
  value: React.ReactNode;
  sub?: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3.5 flex items-start gap-3">
      <div className="mt-0.5 h-7 w-7 rounded-md bg-muted flex items-center justify-center shrink-0">
        <Icon size={14} className="text-muted-foreground" />
      </div>
      <div className="min-w-0">
        <p className="text-[11px] text-muted-foreground leading-none mb-1">{label}</p>
        <p className="text-sm font-medium leading-tight truncate">{value}</p>
        {sub && <p className="text-[11px] text-muted-foreground mt-0.5">{sub}</p>}
      </div>
    </div>
  );
}

// ─── Modal — registrar abono ────────────────────────────────────────────────────
// El abono se registra en la caja abierta de quien lo cobra (para que el
// efectivo cuadre en su corte). Si no tiene caja abierta, el modal le permite
// abrirla ahí mismo antes de capturar el abono.
//
// El monto empieza VACÍO: antes venía lleno con todo el saldo y un toque en
// "Registrar abono" liquidaba la nota sin querer. Si el monto escrito cubre todo
// el saldo (liquida la nota), se pide confirmación antes de guardar.
type MetodoAbono = AbonoFormValues['metodo_pago'];

function RegistrarAbonoModal({
  open, onClose, ventaId, saldoPendiente, onRegistrado, cajaAbierta: cajaAbiertaInicial, clienteNombre,
}: {
  open: boolean;
  onClose: () => void;
  ventaId: number;
  saldoPendiente: number;
  onRegistrado: () => void;
  cajaAbierta: boolean;
  clienteNombre?: string | null;
}) {
  const [pending, startTransition] = useTransition();
  const [cajaAbierta, setCajaAbierta] = useState(cajaAbiertaInicial);
  // Clave de este abono: se repite en cada reintento para no cobrarlo dos veces.
  const [clave, setClave] = useState(nuevaClaveOperacion);
  const [saldoInicial, setSaldoInicial] = useState('0');
  // Pago que liquida la nota, esperando el "Sí, liquidar" (null = capturando el abono).
  const [porConfirmar, setPorConfirmar] = useState<AbonoFormValues | null>(null);
  const centavos = (n: number) => Math.round(Number(n) * 100);
  const liquida = (monto: number) => centavos(monto) >= centavos(saldoPendiente);
  const nombre = primerNombre(clienteNombre);

  function handleAbrirCaja() {
    const monto = Number(saldoInicial);
    if (!Number.isFinite(monto) || monto < 0) { toast.error('Ingresa un efectivo inicial válido.'); return; }
    startTransition(async () => {
      const r = await abrirCaja(monto);
      if (r.error && !r.yaAbierta) { toast.error(r.error); return; }
      toast.success('Caja abierta. Ya puedes registrar el abono.');
      setCajaAbierta(true);
    });
  }
  const { register, handleSubmit, reset, control, formState: { errors } } = useForm<AbonoFormValues>({
    resolver: zodResolver(abonoSchema),
    defaultValues: { monto: undefined, metodo_pago: 'efectivo' },
  });
  const montoEscrito = Number(useWatch({ control, name: 'monto' }) || 0);
  const vaALiquidar = montoEscrito > 0 && liquida(montoEscrito);

  function cerrar() {
    reset();
    setPorConfirmar(null);
    onClose();
  }

  function onSubmit(data: AbonoFormValues) {
    if (centavos(data.monto) > centavos(saldoPendiente)) {
      toast.error(`El abono no puede ser mayor al saldo pendiente (${formatCurrency(saldoPendiente)}).`);
      return;
    }
    // Un pago que cubre todo el saldo liquida la nota: primero se confirma.
    if (liquida(data.monto)) { setPorConfirmar(data); return; }
    guardar(data);
  }

  function guardar(data: AbonoFormValues) {
    const liquidacion = liquida(data.monto);
    startTransition(async () => {
      try {
        const sesion = await getSesionAbierta();
        if (!sesion) {
          // La caja se cerró mientras el modal estaba abierto: volver al paso de abrirla.
          setCajaAbierta(false);
          setPorConfirmar(null);
          toast.error('Tu caja ya no está abierta. Ábrela para registrar el abono.');
          return;
        }
        const r = await registrarAbono({
          clave,
          venta_id: ventaId,
          monto: data.monto,
          metodo_pago: data.metodo_pago,
          sesion_caja_id: sesion.id,
        });
        if (r.incierto) throw new Error('incierto');
        if (r.error !== undefined) { toast.error(r.error); return; }
        setClave(nuevaClaveOperacion());
        toast.success(r.yaRegistrado
          ? `El abono de ${formatCurrency(r.monto)} ya había quedado registrado; no se duplicó.`
          : liquidacion ? 'Nota liquidada.' : 'Abono registrado.');
        reset();
        setPorConfirmar(null);
        onRegistrado();
      } catch {
        toast.error('Se perdió la conexión y no sabemos si el abono se guardó. Presiona "Registrar abono" otra vez: si ya estaba, no se duplica.', { duration: 10000 });
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={v => !v && cerrar()}>
      <DialogContent className="max-w-sm p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-5 pt-5 pb-3 border-b border-border/60">
          <DialogTitle className="text-sm font-semibold">{porConfirmar && cajaAbierta ? 'Liquidar nota' : 'Registrar abono'}</DialogTitle>
        </DialogHeader>
        {!cajaAbierta ? (
          <div className="flex flex-col">
            <div className="px-5 py-4 space-y-3">
              <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-amber-800">
                <Vault size={15} className="shrink-0 mt-0.5" />
                <p className="text-xs leading-relaxed">
                  Para cobrar un abono necesitas <b>abrir tu caja</b>, así el dinero se suma a tu corte del día.
                </p>
              </div>
              <FormField label="Efectivo inicial en caja" type="number" step="0.01" min="0" autoFocus
                value={saldoInicial} onChange={e => setSaldoInicial(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2 px-5 pb-4 border-t border-border/60 pt-3">
              <Button type="button" variant="ghost" onClick={cerrar}><X size={13} /> Cancelar</Button>
              <Button type="button" variant="default" disabled={pending} onClick={handleAbrirCaja}>
                {pending ? 'Abriendo caja…' : 'Abrir caja y continuar'}
              </Button>
            </div>
          </div>
        ) : porConfirmar ? (
          <div className="flex flex-col">
            <div className="px-5 py-4 space-y-3">
              <div className="space-y-1">
                <p className="text-sm font-semibold">¿Liquidar la nota{nombre ? ` de ${nombre}` : ''}?</p>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Se registrará un pago de <b className="text-foreground">{formatCurrency(porConfirmar.monto)}</b>{' '}
                  (todo lo que falta) y la nota quedará <b className="text-foreground">pagada por completo</b>.
                </p>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">¿Cómo paga?</label>
                <select
                  value={porConfirmar.metodo_pago}
                  onChange={e => setPorConfirmar({ ...porConfirmar, metodo_pago: e.target.value as MetodoAbono })}
                  className="w-full h-9 px-3 text-sm rounded-lg border border-border bg-background focus:outline-none focus:ring-2 focus:ring-ring/40"
                >
                  <option value="efectivo">Efectivo</option>
                  <option value="transferencia">Transferencia</option>
                  <option value="tarjeta">Tarjeta</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 pb-4 border-t border-border/60 pt-3">
              <Button type="button" variant="ghost" disabled={pending} onClick={() => setPorConfirmar(null)}>Volver</Button>
              <Button type="button" variant="default" disabled={pending} onClick={() => guardar(porConfirmar)}>
                {pending ? 'Guardando…' : 'Sí, liquidar'}
              </Button>
            </div>
          </div>
        ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col">
          <div className="px-5 py-4 space-y-3">
            <p className="text-xs text-muted-foreground">
              Saldo pendiente: <span className="font-semibold text-foreground">{formatCurrency(saldoPendiente)}</span>
            </p>
            <FormField label="Monto del abono" type="number" step="0.01" min="0" autoFocus
              placeholder="¿Cuánto abona?" error={errors.monto?.message} {...register('monto')} />
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">Método de pago</label>
              <select
                className="w-full h-9 px-3 text-sm rounded-lg border border-border bg-background focus:outline-none focus:ring-2 focus:ring-ring/40"
                {...register('metodo_pago')}
              >
                <option value="efectivo">Efectivo</option>
                <option value="transferencia">Transferencia</option>
                <option value="tarjeta">Tarjeta</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 px-5 pb-4 border-t border-border/60 pt-3">
            <Button type="button" variant="ghost" onClick={cerrar}><X size={13} /> Cancelar</Button>
            <Button type="submit" variant="default" disabled={pending}>
              {pending ? 'Guardando…' : vaALiquidar ? `Liquidar nota (${formatCurrency(saldoPendiente)})` : 'Registrar abono'}
            </Button>
          </div>
        </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ─── Modal — cancelar nota ─────────────────────────────────────────────────────
// Las piezas regresan al inventario. Lo abonado se queda en la tienda, salvo que se
// marque "Devolver dinero": entonces sale de la caja abierta de quien cancela (el corte
// lo descuenta), y si no tiene caja abierta, el modal le deja abrirla ahí mismo.
const MOTIVOS_RAPIDOS = ['Apartado vencido', 'Nota equivocada', 'La clienta ya no lo quiere'];
type MetodoPago = 'efectivo' | 'transferencia' | 'tarjeta';

function CancelarNotaModal({
  open, onClose, venta, abonado, onCancelada, cajaAbierta: cajaAbiertaInicial,
}: {
  open: boolean;
  onClose: () => void;
  venta: Venta;
  abonado: number;
  onCancelada: () => void;
  cajaAbierta: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [motivo, setMotivo] = useState('');
  const [devolver, setDevolver] = useState(false);
  const [montoDev, setMontoDev] = useState(abonado.toFixed(2));
  const [metodoDev, setMetodoDev] = useState<MetodoPago>('efectivo');
  // null = lo que diga la página (se actualiza con router.refresh); true/false = lo que pasó en este modal.
  const [cajaLocal, setCajaAbierta] = useState<boolean | null>(null);
  const cajaAbierta = cajaLocal ?? cajaAbiertaInicial;
  const [saldoInicial, setSaldoInicial] = useState('0');
  const detalles = venta.detalles ?? [];
  const piezas = detalles.reduce((s, d) => s + Number(d.cantidad), 0);
  const monto = Number(montoDev);

  function handleAbrirCaja() {
    const inicial = Number(saldoInicial);
    if (!Number.isFinite(inicial) || inicial < 0) { toast.error('Ingresa un efectivo inicial válido.'); return; }
    startTransition(async () => {
      const r = await abrirCaja(inicial);
      if (r.error && !r.yaAbierta) { toast.error(r.error); return; }
      toast.success('Caja abierta. Ya puedes registrar la devolución.');
      setCajaAbierta(true);
    });
  }

  function confirmar() {
    if (motivo.trim().length < 3) { toast.error('Escribe el motivo de la cancelación.'); return; }
    if (devolver) {
      if (!cajaAbierta) { toast.error('Abre tu caja para registrar la devolución.'); return; }
      if (!Number.isFinite(monto) || monto <= 0) { toast.error('Escribe cuánto se le devuelve.'); return; }
      if (Math.round(monto * 100) > Math.round(abonado * 100)) {
        toast.error(`No se puede devolver más de lo abonado (${formatCurrency(abonado)}).`); return;
      }
    }
    startTransition(async () => {
      let devolucion = null;
      if (devolver) {
        const sesion = await getSesionAbierta();
        if (!sesion) {
          setCajaAbierta(false);
          toast.error('Tu caja ya no está abierta. Ábrela para registrar la devolución.');
          return;
        }
        devolucion = { monto, metodo_pago: metodoDev, sesion_caja_id: sesion.id };
      }
      const r = await cancelarVenta(venta.id, motivo, devolucion);
      if (r?.error) { toast.error(r.error); return; }
      const msgPiezas = `${r.piezas} ${r.piezas === 1 ? 'pieza regresó' : 'piezas regresaron'} al inventario`;
      toast.success(r.devuelto
        ? `Nota cancelada. ${msgPiezas} y se registró la devolución de ${formatCurrency(r.devuelto)}.`
        : `Nota cancelada. ${msgPiezas}.`);
      setMotivo('');
      setDevolver(false);
      onCancelada();
    });
  }

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-md p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-5 pt-5 pb-3 border-b border-border/60">
          <DialogTitle className="text-sm font-semibold">Cancelar nota {venta.folio}</DialogTitle>
        </DialogHeader>
        <div className="px-5 py-4 space-y-4">
          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">
              {piezas === 1 ? 'Esta pieza regresa' : `Estas ${piezas} piezas regresan`} al inventario:
            </p>
            <ul className="rounded-lg border border-border divide-y divide-border/50 text-sm">
              {detalles.map(d => (
                <li key={d.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="truncate">{d.producto_nombre ?? '—'}</span>
                  <span className="text-muted-foreground tabular-nums shrink-0">× {d.cantidad}</span>
                </li>
              ))}
            </ul>
          </div>

          {abonado > 0 && (
            <div className="rounded-lg border border-border px-3 py-3 space-y-3">
              <p className="text-xs">La clienta abonó <b>{formatCurrency(abonado)}</b>.</p>
              <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 accent-primary cursor-pointer"
                  checked={devolver}
                  onChange={e => { setDevolver(e.target.checked); if (e.target.checked) setMontoDev(abonado.toFixed(2)); }}
                />
                Devolver dinero a la clienta
              </label>

              {!devolver ? (
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  Sin marcar, el dinero <b>se queda en la tienda</b>: no sale de caja y sigue contando como cobrado.
                </p>
              ) : !cajaAbierta ? (
                <div className="space-y-3">
                  <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-amber-800">
                    <Vault size={15} className="shrink-0 mt-0.5" />
                    <p className="text-xs leading-relaxed">
                      Para devolver dinero necesitas <b>abrir tu caja</b>, así la salida se descuenta en tu corte del día.
                    </p>
                  </div>
                  <FormField label="Efectivo inicial en caja" type="number" step="0.01" min="0"
                    value={saldoInicial} onChange={e => setSaldoInicial(e.target.value)} />
                  <Button type="button" variant="outline" size="sm" disabled={pending} onClick={handleAbrirCaja}>
                    {pending ? 'Abriendo caja…' : 'Abrir caja'}
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  <FormField label="Monto a devolver" type="number" step="0.01" min="0" max={abonado}
                    value={montoDev} onChange={e => setMontoDev(e.target.value)} />
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">¿Cómo se le devuelve?</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(Object.keys(METODO_LABEL) as MetodoPago[]).map(m => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setMetodoDev(m)}
                          className={cn(
                            'flex items-center justify-center gap-1.5 rounded-md px-2 py-2 text-xs font-medium border transition-colors',
                            metodoDev === m ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-muted',
                          )}
                        >
                          {METODO_ICON[m]}
                          {METODO_LABEL[m]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-amber-800">
                    <Info size={15} className="shrink-0 mt-0.5" />
                    <p className="text-xs leading-relaxed">
                      Se registra como <b>salida de tu caja</b>
                      {metodoDev === 'efectivo' ? ': se descuenta del efectivo esperado en tu corte.' : ' y se resta de lo cobrado.'}
                      {Number.isFinite(monto) && monto > 0 && Math.round(monto * 100) < Math.round(abonado * 100) && (
                        <> Los {formatCurrency(abonado - monto)} restantes se quedan en la tienda.</>
                      )}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Motivo</label>
            <div className="flex flex-wrap gap-1.5">
              {MOTIVOS_RAPIDOS.map(m => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMotivo(m)}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-xs font-medium border transition-colors',
                    motivo === m ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-muted',
                  )}
                >
                  {m}
                </button>
              ))}
            </div>
            <Textarea
              value={motivo}
              onChange={e => setMotivo(e.target.value)}
              maxLength={255}
              rows={2}
              placeholder="Ej. Pasaron 30 días y no regresó a pagar"
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 px-5 pb-4 border-t border-border/60 pt-3">
          <Button type="button" variant="ghost" onClick={onClose}>Volver</Button>
          <Button type="button" variant="destructive" disabled={pending} onClick={confirmar}>
            <Ban size={13} />
            {pending ? 'Cancelando…' : 'Cancelar nota'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Vista principal ──────────────────────────────────────────────────────────
export default function VentaDetalleView({ venta, puedeAbonar, puedeEditar, cajaAbierta, tokenPublico }: {
  venta: Venta;
  /** Token del enlace público de la nota (/nota/<token>) para mandarla por WhatsApp. */
  tokenPublico: string;
  puedeAbonar: boolean;
  /** Ventas › Editar: cancelar la nota o cambiarle los productos (solo apartados). */
  puedeEditar: boolean;
  cajaAbierta: boolean;
}) {
  const router = useRouter();
  const [modalAbono, setModalAbono] = useState(false);
  const [modalCancelar, setModalCancelar] = useState(false);

  const detalles          = venta.detalles ?? [];
  const descuentoTotal    = detalles.reduce((s, d) => s + Number(d.descuento_aplicado ?? 0), 0);
  const subtotalBruto     = detalles.reduce((s, d) => s + Number(d.subtotal) + Number(d.descuento_aplicado ?? 0), 0);
  const descuentoGlobal   = Number(venta.descuento_monto ?? 0);
  const hayDescuento      = descuentoTotal > 0 || descuentoGlobal > 0;
  const esCredito         = venta.tipo_venta === 'credito';
  const saldoPendiente    = Number(venta.saldo_pendiente ?? 0);
  const abonos            = venta.abonos ?? [];
  // Neto: lo abonado menos lo que se le devolvió a la clienta al cancelar.
  const abonado           = Number(venta.total) - saldoPendiente;
  const devuelto          = -abonos.filter(a => a.tipo === 'devolucion').reduce((s, a) => s + Number(a.monto), 0);
  const cancelada         = venta.estado === 'cancelada';
  // Por ahora solo los apartados se cancelan o se cambian. Uno liquidado ya no se
  // cancela (la clienta se llevó sus piezas), solo se le pueden cambiar productos.
  const puedeCambiar      = puedeEditar && esCredito && !cancelada;
  const puedeCancelar     = puedeCambiar && saldoPendiente > 0;

  return (
    <div className="max-w-4xl space-y-6">

      {/* ── Header ── */}
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 -ml-1.5"
            onClick={() => router.push('/ventas')}
          >
            <ArrowLeft size={16} />
          </Button>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-lg font-semibold tracking-tight">
                Venta
              </h1>
              <span className="font-mono text-sm text-muted-foreground bg-muted px-2 py-0.5 rounded-md">
                {venta.folio}
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 first-letter:uppercase">
              {formatDateLong(venta.creado_at)} · {formatTime(venta.creado_at)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          {puedeCambiar && (
            <Button variant="outline" className="gap-1.5"
              onClick={() => router.push(`/ventas/nueva/wizard?sustituir=${venta.id}`)}>
              <Replace size={14} />
              Cambiar productos
            </Button>
          )}
          {puedeCancelar && (
            <Button variant="destructive" className="gap-1.5" onClick={() => setModalCancelar(true)}>
              <Ban size={14} />
              Cancelar nota
            </Button>
          )}
          {!cancelada && (
            <CompartirNota
              token={tokenPublico}
              clienteNombre={venta.cliente_nombre}
              telefono={venta.cliente_telefono}
              esApartado={esCredito}
            />
          )}
          <Button
            onClick={() => window.open(`/api/pdf/${venta.id}`, '_blank')}
            className="gap-1.5"
            variant="outline"
          >
            <FileDown size={14} />
            Descargar PDF
          </Button>
        </div>
      </div>

      {/* ── Nota cancelada / cambiada ── */}
      {cancelada && (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-800">
          <Ban size={16} className="shrink-0 mt-0.5" />
          <div className="text-sm space-y-0.5">
            <p className="font-semibold">
              {venta.sustituida_por ? 'Nota cambiada' : 'Nota cancelada'}
              {venta.cancelada_at && <> el {formatDateShort(venta.cancelada_at)}</>}
              {venta.cancelada_por_nombre && <> por {venta.cancelada_por_nombre}</>}
            </p>
            {venta.sustituida_por ? (
              <p>
                Se le cambiaron los productos: sus abonos pasaron a la nota{' '}
                <Link href={`/ventas/${venta.sustituida_por}`} className="font-mono font-semibold underline underline-offset-2">
                  {venta.sustituida_por_folio ?? 'nueva'}
                </Link>.
              </p>
            ) : (
              <p>
                {venta.motivo_cancelacion && <>Motivo: {venta.motivo_cancelacion}. </>}
                Las piezas regresaron al inventario
                {devuelto > 0
                  ? <>; se le devolvieron {formatCurrency(devuelto)} a la clienta
                      {abonado > 0 ? <> y {formatCurrency(abonado)} se quedaron en la tienda.</> : '.'}</>
                  : abonado > 0 ? <>; lo abonado ({formatCurrency(abonado)}) se quedó en la tienda.</> : '.'}
              </p>
            )}
          </div>
        </div>
      )}
      {venta.sustituye_a && (
        <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3">
          <Replace size={16} className="shrink-0 mt-0.5 text-muted-foreground" />
          <p className="text-sm">
            Esta nota reemplaza a la nota{' '}
            <Link href={`/ventas/${venta.sustituye_a}`} className="font-mono font-semibold underline underline-offset-2">
              {venta.sustituye_a_folio ?? 'anterior'}
            </Link>{' '}
            (cambio de productos). Sus abonos vienen de esa nota.
          </p>
        </div>
      )}

      {/* ── Stat cards ── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard
          icon={Receipt}
          label={esCredito ? 'Total de la venta' : 'Total cobrado'}
          value={<span className="text-base font-bold">{formatCurrency(Number(venta.total))}</span>}
        />
        {esCredito && cancelada ? (
          <StatCard
            icon={Ban}
            label="Estado"
            value={<span className="text-base font-bold text-red-600">{venta.sustituida_por ? 'Cambiada' : 'Cancelada'}</span>}
            sub={venta.sustituida_por ? 'Ver la nota nueva'
              : abonado > 0 ? `Se quedó en tienda: ${formatCurrency(abonado)}`
              : devuelto > 0 ? 'Anticipo devuelto' : 'Sin abonos'}
          />
        ) : esCredito ? (
          <StatCard
            icon={Wallet}
            label="Saldo pendiente"
            value={
              <span className={cn('text-base font-bold', saldoPendiente > 0 ? 'text-amber-600' : 'text-green-600')}>
                {formatCurrency(saldoPendiente)}
              </span>
            }
            sub={saldoPendiente > 0
              ? 'Venta a crédito'
              : venta.ultimo_abono ? `Liquidada el ${formatDateShort(venta.ultimo_abono)}` : 'Liquidada'}
          />
        ) : (
          <StatCard
            icon={CreditCard}
            label="Método de pago"
            value={venta.metodo_pago ? METODO_LABEL[venta.metodo_pago] : '—'}
          />
        )}
        <StatCard
          icon={User}
          label="Cliente"
          value={venta.cliente_nombre ?? 'Público general'}
        />
        <StatCard
          icon={Store}
          label="Vendedor"
          value={venta.usuario_nombre ?? '—'}
        />
      </div>

      {/* ── Panel principal ── */}
      <div className="rounded-xl border border-border bg-card overflow-hidden">

        {/* Cabecera del panel */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border/60 bg-muted/30">
          <div className="flex items-center gap-2">
            <Package size={14} className="text-muted-foreground" />
            <span className="text-sm font-medium">
              {detalles.length} {detalles.length === 1 ? 'producto' : 'productos'}
            </span>
          </div>
        </div>

        {/* Tabla de productos */}
        <div className="px-5">
          {/* Cabecera de columnas */}
          <div className="grid grid-cols-[1fr_80px_100px_100px] gap-3 py-2.5 border-b border-border/40">
            <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Producto</span>
            <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground text-center">Cant.</span>
            <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground text-right">Precio unit.</span>
            <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground text-right">Subtotal</span>
          </div>

          {/* Filas */}
          {detalles.map((d, i) => {
            const tieneDescuento = Number(d.descuento_aplicado) > 0;
            return (
              <div
                key={d.id}
                className={`grid grid-cols-[1fr_80px_100px_100px] gap-3 py-3.5 items-center ${
                  i < detalles.length - 1 ? 'border-b border-border/30' : ''
                }`}
              >
                {/* Producto */}
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-8 w-8 rounded-md bg-muted flex items-center justify-center shrink-0">
                    <Package size={13} className="text-muted-foreground" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium leading-tight truncate">
                      {d.producto_nombre ?? '—'}
                    </p>
                    {d.producto_sku && (
                      <p className="text-[11px] font-mono text-muted-foreground">{d.producto_sku}</p>
                    )}
                    {tieneDescuento && (
                      <span className="inline-block mt-0.5 text-[10px] font-medium text-green-700 bg-green-50 border border-green-200 rounded px-1.5 py-px">
                        Descuento −{formatCurrency(Number(d.descuento_aplicado))}
                      </span>
                    )}
                  </div>
                </div>

                {/* Cantidad */}
                <p className="text-sm text-center tabular-nums">{d.cantidad}</p>

                {/* Precio unitario */}
                <div className="text-right">
                  <p className="text-sm tabular-nums">{formatCurrency(Number(d.precio_unitario))}</p>
                  {tieneDescuento && (
                    <p className="text-[11px] text-muted-foreground line-through tabular-nums">
                      {formatCurrency(Number(d.precio_unitario) + Number(d.descuento_aplicado) / d.cantidad)}
                    </p>
                  )}
                </div>

                {/* Subtotal */}
                <p className="text-sm font-semibold text-right tabular-nums">
                  {formatCurrency(Number(d.subtotal))}
                </p>
              </div>
            );
          })}
        </div>

        {/* Totales */}
        <div className="border-t border-border/60 bg-muted/20 px-5 py-4">
          <div className="flex flex-col items-end gap-1.5 text-sm">
            {hayDescuento && (
              <>
                <div className="flex items-center gap-12">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span className="tabular-nums w-28 text-right">{formatCurrency(subtotalBruto)}</span>
                </div>
                {descuentoTotal > 0 && (
                  <div className="flex items-center gap-12">
                    <span className="text-green-700 font-medium">Descuento promoción</span>
                    <span className="tabular-nums w-28 text-right text-green-700 font-medium">
                      −{formatCurrency(descuentoTotal)}
                    </span>
                  </div>
                )}
                {descuentoGlobal > 0 && (
                  <div className="flex items-center gap-12">
                    <span className="text-green-700 font-medium">
                      Descuento ({venta.descuento_porcentaje}%)
                    </span>
                    <span className="tabular-nums w-28 text-right text-green-700 font-medium">
                      −{formatCurrency(descuentoGlobal)}
                    </span>
                  </div>
                )}
                <Separator className="my-1 w-52" />
              </>
            )}
            <div className="flex items-center gap-12">
              <span className="font-semibold">Total</span>
              <span className="tabular-nums w-28 text-right text-base font-bold">
                {formatCurrency(Number(venta.total))}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* ── Historial de abonos (solo ventas a crédito) ── */}
      {esCredito && (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-border/60 bg-muted/30">
            <div className="flex items-center gap-2">
              <Wallet size={14} className="text-muted-foreground" />
              <span className="text-sm font-medium">Historial de abonos</span>
            </div>
            {saldoPendiente > 0 && !cancelada && (puedeAbonar ? (
              <Button size="sm" onClick={() => setModalAbono(true)}>
                <Plus size={13} />
                Registrar abono
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground">
                Sin permiso para registrar abonos · pídelo al administrador
              </span>
            ))}
          </div>

          {abonos.length === 0 ? (
            <div className="px-5 py-6 text-center text-sm text-muted-foreground">
              Aún no se ha registrado ningún abono.
            </div>
          ) : (
            <div className="divide-y divide-border/50">
              {abonos.map(a => (
                <div key={a.id} className="flex items-center justify-between px-5 py-3">
                  <div className="flex items-center gap-2.5">
                    <div className="h-7 w-7 rounded-md bg-muted flex items-center justify-center shrink-0">
                      {METODO_ICON[a.metodo_pago]}
                    </div>
                    <div>
                      <p className={cn('text-sm font-medium', a.tipo === 'devolucion' && 'text-red-600')}>
                        {a.tipo === 'devolucion' ? `Devolución a la clienta · ${METODO_LABEL[a.metodo_pago]}` : METODO_LABEL[a.metodo_pago]}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {formatDateLong(a.creado_at)} · {formatTime(a.creado_at)} · {a.usuario_nombre ?? '—'}
                      </p>
                    </div>
                  </div>
                  <p className={cn('text-sm font-semibold tabular-nums', a.tipo === 'devolucion' && 'text-red-600')}>
                    {formatCurrency(Number(a.monto))}
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="border-t border-border/60 bg-muted/20 px-5 py-3 flex items-center justify-between">
            <span className="text-sm text-muted-foreground">
              {devuelto > 0 ? 'Abonado menos lo devuelto' : 'Total abonado'}
            </span>
            <span className="text-sm font-semibold tabular-nums">
              {formatCurrency(abonado)}
            </span>
          </div>
        </div>
      )}

      {puedeCancelar && (
        <CancelarNotaModal
          open={modalCancelar}
          onClose={() => setModalCancelar(false)}
          venta={venta}
          abonado={abonado}
          cajaAbierta={cajaAbierta}
          onCancelada={() => { setModalCancelar(false); router.refresh(); }}
        />
      )}

      <RegistrarAbonoModal
        open={modalAbono}
        onClose={() => setModalAbono(false)}
        ventaId={venta.id}
        saldoPendiente={saldoPendiente}
        cajaAbierta={cajaAbierta}
        clienteNombre={venta.cliente_nombre}
        onRegistrado={() => { setModalAbono(false); router.refresh(); }}
      />
    </div>
  );
}
