'use client';

import { useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Banknote, CreditCard, ArrowRightLeft, LockKeyhole, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetFooter } from '@/components/ui/sheet';
import { FormField } from '@/components/ui/form-field';
import { cerrarCaja, type SesionCajaDetalle } from '@/actions/caja';
import { zodResolver, cerrarCajaSchema, type CerrarCajaFormValues } from '@/lib/validations';
import { formatCurrency } from '@/lib/utils';

// Corte de caja: lo usan "Nueva venta" (cada quien cierra la suya) y la pantalla Caja (un
// administrador cierra la de cualquiera).
export function CerrarCajaSheet({
  open, sesion, deOtraPersona = false, onClose, onCerrada,
}: {
  open: boolean;
  sesion: SesionCajaDetalle;
  /** Un administrador cierra la caja que abrió otra persona. */
  deOtraPersona?: boolean;
  onClose: () => void;
  onCerrada: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [resultado, setResultado] = useState<{ esperado: number; diferencia: number } | null>(null);

  const { register, handleSubmit, watch, setValue, formState: { errors } } = useForm<CerrarCajaFormValues>({
    resolver: zodResolver(cerrarCajaSchema),
    defaultValues: { saldo_declarado: '' as unknown as number },
  });

  const saldoDeclarado   = watch('saldo_declarado');
  const efectivoEnCaja   = Number(sesion.saldo_inicial) + Number(sesion.monto_efectivo);
  const diferenciaPrev   = saldoDeclarado ? Number(saldoDeclarado) - efectivoEnCaja : null;

  function onSubmit(data: CerrarCajaFormValues) {
    startTransition(async () => {
      const r = await cerrarCaja(sesion.id, data.saldo_declarado).catch(() => null);
      if (!r) { toast.error('Se perdió la conexión. Vuelve a intentarlo.'); return; }
      if (r?.error) { toast.error(r.error); return; }
      setResultado({ esperado: r.esperado!, diferencia: r.diferencia! });
    });
  }

  // Pantalla de resultado
  if (resultado) {
    const { diferencia } = resultado;
    const cuadrada = Math.abs(diferencia) < 1;
    return (
      <Sheet open={open} onOpenChange={() => { onClose(); onCerrada(); }}>
        <SheetContent side="right" className="w-full sm:max-w-sm p-0 flex flex-col gap-0">
          <SheetHeader className="px-5 pt-5 pb-4 border-b border-border/60">
            <SheetTitle className="text-sm font-semibold">Caja cerrada</SheetTitle>
          </SheetHeader>
          <div className="flex-1 px-5 py-6 space-y-5">
            <div className="flex flex-col items-center gap-3 text-center">
              <div className={`h-14 w-14 rounded-full flex items-center justify-center ${cuadrada ? 'bg-green-100' : 'bg-amber-100'}`}>
                {cuadrada
                  ? <CheckCircle2 size={28} className="text-green-600" />
                  : <AlertTriangle size={28} className="text-amber-600" />
                }
              </div>
              <div>
                <p className="font-semibold">
                  {cuadrada ? '¡Caja cuadrada!' : diferencia > 0 ? 'Sobrante en caja' : 'Faltante en caja'}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {cuadrada ? 'El efectivo declarado coincide.' : `Diferencia de ${formatCurrency(Math.abs(diferencia))}`}
                </p>
              </div>
            </div>
            <div className="rounded-xl border border-border divide-y divide-border/50">
              <div className="flex justify-between px-4 py-3 text-sm">
                <span className="text-muted-foreground">Total vendido</span>
                <span className="font-semibold">{formatCurrency(Number(sesion.total_ventas))}</span>
              </div>
              <div className="flex justify-between px-4 py-3 text-sm">
                <span className="text-muted-foreground">Esperado en caja</span>
                <span className="font-semibold">{formatCurrency(resultado.esperado)}</span>
              </div>
              {!cuadrada && (
                <div className={`flex justify-between px-4 py-3 text-sm font-semibold ${diferencia > 0 ? 'text-amber-600' : 'text-red-600'}`}>
                  <span>{diferencia > 0 ? 'Sobrante' : 'Faltante'}</span>
                  <span>{diferencia > 0 ? '+' : ''}{formatCurrency(diferencia)}</span>
                </div>
              )}
            </div>
          </div>
          <SheetFooter className="border-t border-border/60 px-5 py-3">
            <Button variant="default" className="w-full" onClick={() => { onClose(); onCerrada(); }}>
              Finalizar
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Sheet open={open} onOpenChange={v => !v && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-sm p-0 flex flex-col gap-0">
        <SheetHeader className="px-5 pt-5 pb-4 border-b border-border/60">
          <SheetTitle className="text-sm font-semibold">
            {deOtraPersona ? `Cerrar la caja de ${sesion.usuario_nombre}` : 'Cerrar caja'}
          </SheetTitle>
          <SheetDescription className="text-xs">
            {deOtraPersona
              ? 'Escribe el efectivo final de esta caja. Quedará registrado que la cerraste tú.'
              : 'Cuenta el efectivo físico e ingrésalo para calcular la diferencia.'}
          </SheetDescription>
        </SheetHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col flex-1">
          <div className="flex-1 px-5 py-5 space-y-4">
            <div className="rounded-xl border border-border divide-y divide-border/50">
              <div className="flex justify-between px-4 py-2.5 text-sm">
                <span className="text-muted-foreground">Ingresos de la sesión</span>
                <span className="font-semibold tabular-nums">{formatCurrency(Number(sesion.total_ventas))}</span>
              </div>
              <div className="flex justify-between px-4 py-2.5 text-sm">
                <span className="flex items-center gap-1.5 text-muted-foreground"><Banknote size={13}/> Efectivo</span>
                <span className="tabular-nums">{formatCurrency(Number(sesion.monto_efectivo))}</span>
              </div>
              <div className="flex justify-between px-4 py-2.5 text-sm">
                <span className="flex items-center gap-1.5 text-muted-foreground"><ArrowRightLeft size={13}/> Transferencia</span>
                <span className="tabular-nums">{formatCurrency(Number(sesion.monto_transferencia))}</span>
              </div>
              <div className="flex justify-between px-4 py-2.5 text-sm">
                <span className="flex items-center gap-1.5 text-muted-foreground"><CreditCard size={13}/> Tarjeta</span>
                <span className="tabular-nums">{formatCurrency(Number(sesion.monto_tarjeta))}</span>
              </div>
              <div className="flex justify-between px-4 py-2.5 text-sm bg-muted/30">
                <span className="text-muted-foreground font-medium">Efectivo esperado en caja</span>
                <span className="font-bold tabular-nums">{formatCurrency(efectivoEnCaja)}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <FormField
                label={deOtraPersona ? 'Efectivo final de la caja (MXN)' : 'Efectivo que tienes en caja (MXN)'}
                type="number" min="0" step="0.01" placeholder="0.00"
                description={deOtraPersona ? undefined : 'Cuenta los billetes y monedas físicamente'}
                error={errors.saldo_declarado?.message}
                autoFocus
                {...register('saldo_declarado')}
              />
              <button
                type="button"
                onClick={() => setValue('saldo_declarado', efectivoEnCaja, { shouldValidate: true })}
                className="text-xs text-green-700 hover:text-foreground hover:underline transition-colors"
              >
                Usar el monto esperado ({formatCurrency(efectivoEnCaja)})
              </button>
            </div>

            {diferenciaPrev !== null && (
              <div className={`flex items-center justify-between rounded-lg px-4 py-3 text-sm font-medium border ${
                Math.abs(diferenciaPrev) < 1
                  ? 'bg-green-50 border-green-200 text-green-700'
                  : diferenciaPrev > 0
                  ? 'bg-amber-50 border-amber-200 text-amber-700'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}>
                <span>{Math.abs(diferenciaPrev) < 1 ? 'Caja cuadrada' : diferenciaPrev > 0 ? '↑ Sobrante' : 'Faltante'}</span>
                {Math.abs(diferenciaPrev) >= 1 && <span className="tabular-nums">{formatCurrency(Math.abs(diferenciaPrev))}</span>}
              </div>
            )}
          </div>
          <SheetFooter className="border-t border-border/60 px-5 py-3 flex-row gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>Cancelar</Button>
            <Button type="submit" variant="destructive" disabled={pending} className="flex-1">
              <LockKeyhole size={13} />
              {pending ? 'Cerrando…' : 'Cerrar caja'}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
