'use client';

import { useState, useEffect, useRef, useTransition, useCallback } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import {
  ShoppingCart, User, CreditCard, ClipboardList,
  Search, Plus, Minus, Trash2, X,
  CheckCircle2, ArrowLeft, ArrowRight,
  Banknote, ArrowRightLeft, FileDown, Package,
  UserPlus, Calculator, Replace, TriangleAlert,
} from 'lucide-react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { FormField } from '@/components/ui/form-field';
import { PaginationControls } from '@/components/ui/pagination-controls';
import { cn } from '@/lib/utils';
import { tienePunteroFino } from '@/lib/dispositivo';
import { centavos, formatCurrency } from '@/lib/utils';
import { nuevaClaveOperacion } from '@/lib/clave-operacion';
import { calcularCarrito, calcularCandidatosDescuento } from '@/lib/promocion';
import { procesarVenta, type NotaParaSustituir } from '@/actions/ventas';
import { CompartirNota } from '@/components/ui-custom/compartir-nota';
import { crearCliente } from '@/actions/clientes';
import { listarProductosPOS } from '@/actions/productos';
import { zodResolver, clienteSchema, type ClienteFormValues } from '@/lib/validations';
import type { Producto, Cliente } from '@/types';

// ─── Tipos locales ─────────────────────────────────────────────────────────────
interface LineaCarrito { producto: Producto; cantidad: number }
type MetodoPago = 'efectivo' | 'transferencia' | 'tarjeta';
type TipoVenta = 'contado' | 'credito';
type DescuentoGlobal = number | null;
interface VentaExitosa {
  ventaId: number; folio: string; tipoVenta: TipoVenta; saldoPendiente: number;
  /** Folio de la nota que esta reemplazó (cambio de productos). */
  folioSustituido: string | null;
  /** Token del enlace público de la nota, para mandarla por WhatsApp. */
  tokenNota: string;
}

const OPCIONES_DESCUENTO_GLOBAL = [10, 20, 30] as const;

const PASOS = [
  { n: 1, label: 'Productos',  icon: ShoppingCart },
  { n: 2, label: 'Cliente',    icon: User         },
  { n: 3, label: 'Pago',       icon: CreditCard   },
  { n: 4, label: 'Confirmar',  icon: ClipboardList },
] as const;

const METODOS: { value: MetodoPago; label: string; icon: React.ReactNode; desc: string }[] = [
  { value: 'efectivo',      label: 'Efectivo',      desc: 'Pago en billetes o monedas',  icon: <Banknote size={20} />      },
  { value: 'transferencia', label: 'Transferencia', desc: 'Transferencia bancaria / SPEI', icon: <ArrowRightLeft size={20} /> },
  { value: 'tarjeta',       label: 'Tarjeta',       desc: 'Débito o crédito',             icon: <CreditCard size={20} />    },
];

// ─── Stepper ───────────────────────────────────────────────────────────────────
function Stepper({ paso }: { paso: number }) {
  return (
    <div className="flex items-center">
      {PASOS.map((p, i) => {
        const activo     = paso === p.n;
        const completado = paso > p.n;
        const Icon       = p.icon;
        return (
          <div key={p.n} className="flex items-center flex-1 last:flex-none">
            <div className="flex flex-col items-center gap-1.5">
              <div className={cn(
                'h-8 w-8 rounded-full flex items-center justify-center border-2 transition-all duration-200',
                activo    && 'border-foreground bg-foreground text-background',
                completado && 'border-foreground bg-foreground text-background',
                !activo && !completado && 'border-border bg-background text-muted-foreground',
              )}>
                {completado
                  ? <CheckCircle2 size={14} />
                  : <Icon size={13} />
                }
              </div>
              <span className={cn(
                'text-[11px] font-medium whitespace-nowrap',
                activo    && 'text-foreground',
                completado && 'text-muted-foreground',
                !activo && !completado && 'text-muted-foreground/50',
              )}>
                {p.label}
              </span>
            </div>
            {i < PASOS.length - 1 && (
              <div className={cn(
                'flex-1 h-px mx-3 mb-5 transition-colors duration-300',
                paso > p.n ? 'bg-foreground' : 'bg-border',
              )} />
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─── Selector de descuento global (atajos 10/20/30% o porcentaje libre) ────────
function SelectorDescuentoGlobal({
  valor, onChange,
}: {
  valor: DescuentoGlobal;
  onChange: (v: DescuentoGlobal) => void;
}) {
  // Texto del campo libre. Vacío = el valor (si hay) viene de un botón.
  const [texto, setTexto] = useState('');

  function handleInput(entrada: string) {
    const soloDigitos = entrada.replace(/\D/g, '');
    if (soloDigitos === '') {
      setTexto('');
      return onChange(null);
    }
    const pct = Math.min(100, parseInt(soloDigitos, 10));
    setTexto(pct > 0 ? String(pct) : '');
    onChange(pct > 0 ? pct : null);
  }

  function handleBoton(pct: number) {
    setTexto('');
    onChange(valor === pct && texto === '' ? null : pct);
  }

  // `valor != null` cubre el caso en que el padre resetea el descuento (tras cobrar).
  const esPersonalizado = texto !== '' && valor != null;
  // "Otro" se reemplaza por el input mientras se escribe; al salir vuelve a ser botón.
  const [editando, setEditando] = useState(false);

  const claseBoton = (activo: boolean) => cn(
    'px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors',
    activo
      ? 'bg-foreground text-background border-foreground'
      : 'border-border hover:bg-muted',
  );

  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-medium text-muted-foreground">Descuento adicional</span>
      <div className="flex items-center gap-1.5">
        {OPCIONES_DESCUENTO_GLOBAL.map(pct => (
          <button
            key={pct}
            type="button"
            onClick={() => handleBoton(pct)}
            className={claseBoton(valor === pct && !esPersonalizado)}
          >
            {pct}%
          </button>
        ))}
        {editando ? (
          <label className="flex items-center rounded-md border border-foreground px-2.5 py-1 text-xs font-semibold cursor-text">
            <input
              type="text"
              inputMode="numeric"
              autoFocus
              aria-label="Porcentaje de descuento personalizado"
              value={esPersonalizado ? texto : ''}
              onChange={e => handleInput(e.target.value)}
              onBlur={() => setEditando(false)}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
              }}
              className="w-6 bg-transparent text-right tabular-nums outline-none"
            />
            %
          </label>
        ) : (
          <button
            type="button"
            onClick={() => setEditando(true)}
            className={claseBoton(esPersonalizado)}
          >
            {esPersonalizado ? `${texto}%` : 'Otro'}
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Paso 1 — Productos ────────────────────────────────────────────────────────
function PasoProductos({
  lineas, carrito, candidatosDescuento, productosConDescuento, descuentoGlobalPct,
  onAbrirBuscador, onCantidad, onEliminar, onToggleDescuento, onSetDescuentoGlobal,
}: {
  lineas: LineaCarrito[];
  carrito: ReturnType<typeof calcularCarrito>;
  candidatosDescuento: ReturnType<typeof calcularCandidatosDescuento>;
  productosConDescuento: Set<number>;
  descuentoGlobalPct: DescuentoGlobal;
  onAbrirBuscador: () => void;
  onCantidad: (id: number, delta: number) => void;
  onEliminar: (id: number) => void;
  onToggleDescuento: (id: number) => void;
  onSetDescuentoGlobal: (v: DescuentoGlobal) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold">Productos del carrito</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Agrega los artículos que lleva el cliente</p>
        </div>
        <Button variant="outline" onClick={onAbrirBuscador}>
          <Search size={13} />
          Buscar producto
        </Button>
      </div>

      {lineas.length === 0 ? (
        <div
          onClick={onAbrirBuscador}
          className="rounded-xl border-2 border-dashed border-border py-14 flex flex-col items-center gap-3 text-muted-foreground cursor-pointer hover:border-foreground/30 hover:bg-muted/30 transition-all"
        >
          <div className="h-12 w-12 rounded-full bg-muted flex items-center justify-center">
            <ShoppingCart size={20} className="opacity-50" />
          </div>
          <div className="text-center">
            <p className="text-sm font-medium">El carrito está vacío</p>
            <p className="text-xs text-muted-foreground/70 mt-0.5">Haz clic para buscar productos</p>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-border overflow-hidden">
          {/* Cabecera */}
          <div className="grid grid-cols-[1fr_120px_100px_32px] gap-3 px-4 py-2.5 bg-muted/40 border-b border-border">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Producto</span>
            <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground text-center">Cantidad</span>
            <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground text-right">Subtotal</span>
            <span />
          </div>

          {/* Filas */}
          <div className="divide-y divide-border/50">
            {carrito.items.map(item => {
              const esCandidato = candidatosDescuento.some(c => c.producto_id === item.producto.id);
              return (
              <div key={item.producto.id} className="grid grid-cols-[1fr_120px_100px_32px] gap-3 px-4 py-3 items-center">
                {/* Info producto */}
                <div className="flex items-center gap-2.5 min-w-0">
                  {item.producto.imagen_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.producto.imagen_url} alt={item.producto.nombre}
                      className="h-8 w-8 rounded-md object-cover shrink-0" />
                  ) : (
                    <div className="h-8 w-8 rounded-md bg-muted flex items-center justify-center shrink-0">
                      <Package size={13} className="text-muted-foreground" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{item.producto.nombre}</p>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="text-[11px] font-mono text-muted-foreground">{item.producto.sku}</span>
                      {item.producto.precio_descuento && (
                        <span className="text-[10px] text-green-700 bg-green-50 border border-green-200 rounded px-1.5 py-px font-medium">
                          Antes {formatCurrency(item.producto.precio)}
                        </span>
                      )}
                      {item.descuento_aplicado > 0 && (
                        <span className="text-[10px] text-green-700 bg-green-50 border border-green-200 rounded px-1.5 py-px font-medium">
                          −{formatCurrency(item.descuento_aplicado)}
                        </span>
                      )}
                    </div>
                    {esCandidato && (
                      <label className="flex items-center gap-1.5 mt-1 text-[11px] text-muted-foreground cursor-pointer select-none w-fit">
                        <input
                          type="checkbox"
                          className="h-3 w-3 accent-green-600"
                          checked={productosConDescuento.has(item.producto.id)}
                          onChange={() => onToggleDescuento(item.producto.id)}
                        />
                        Aplicar 20% desde la 4ta pieza
                      </label>
                    )}
                  </div>
                </div>

                {/* Cantidad */}
                <div className="flex items-center gap-1.5 justify-center">
                  <button onClick={() => onCantidad(item.producto.id, -1)}
                    className="h-6 w-6 rounded-md border border-border flex items-center justify-center hover:bg-muted transition-colors">
                    <Minus size={11} />
                  </button>
                  <span className="w-6 text-center text-sm font-semibold tabular-nums">{item.cantidad}</span>
                  <button
                    onClick={() => onCantidad(item.producto.id, 1)}
                    disabled={item.cantidad >= Number(item.producto.stock ?? 0)}
                    className="h-6 w-6 rounded-md border border-border flex items-center justify-center hover:bg-muted transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                  >
                    <Plus size={11} />
                  </button>
                </div>

                {/* Subtotal */}
                <p className="text-sm font-semibold text-right tabular-nums">{formatCurrency(item.subtotal)}</p>

                {/* Eliminar */}
                <button onClick={() => onEliminar(item.producto.id)}
                  className="h-6 w-6 rounded-md flex items-center justify-center text-muted-foreground/40 hover:text-destructive hover:bg-destructive/10 transition-colors">
                  <Trash2 size={12} />
                </button>
              </div>
              );
            })}
          </div>

          {/* Totales */}
          <div className="px-4 py-3 border-t border-border bg-muted/20 space-y-2">
            {carrito.promocion_aplicada && (
              <div className="flex justify-between text-sm text-green-700">
                <span className="font-medium">Descuento (promoción 4x3)</span>
                <span className="tabular-nums font-semibold">−{formatCurrency(carrito.descuento_total)}</span>
              </div>
            )}

            <SelectorDescuentoGlobal valor={descuentoGlobalPct} onChange={onSetDescuentoGlobal} />

            {carrito.descuento_global_monto > 0 && (
              <div className="flex justify-between text-sm text-green-700">
                <span className="font-medium">Descuento ({carrito.descuento_global_porcentaje}%)</span>
                <span className="tabular-nums font-semibold">−{formatCurrency(carrito.descuento_global_monto)}</span>
              </div>
            )}

            <Separator />

            <div className="flex justify-between font-bold text-base">
              <span>Total</span>
              <span className="tabular-nums">{formatCurrency(carrito.total)}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Paso 2 — Cliente ──────────────────────────────────────────────────────────
function PasoCliente({
  cliente, query, clientes, requerido,
  onQueryChange, onSeleccionar, onQuitar, onNuevo,
}: {
  cliente: Cliente | null;
  query: string;
  clientes: Cliente[];
  requerido: boolean;
  onQueryChange: (q: string) => void;
  onSeleccionar: (c: Cliente) => void;
  onQuitar: () => void;
  onNuevo: () => void;
}) {
  // Filtro en el momento sobre la lista ya cargada — sin ida y vuelta al
  // servidor, así que los resultados se reducen al instante mientras escribes.
  const q = query.trim().toLowerCase();
  const resultados = q === ''
    ? clientes
    : clientes.filter(c =>
        c.nombre.toLowerCase().includes(q) ||
        (c.telefono ?? '').toLowerCase().includes(q) ||
        (c.email ?? '').toLowerCase().includes(q)
      );

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold">Seleccionar cliente</h3>
        <p className="text-xs text-muted-foreground mt-0.5">
          {requerido
            ? 'Obligatorio — una venta a crédito necesita saber a quién cobrarle'
            : 'Opcional — puedes continuar como público general'}
        </p>
      </div>

      {/* Cliente seleccionado */}
      {cliente ? (
        <div className="rounded-xl border border-border bg-muted/20 px-4 py-3.5 flex items-center gap-3">
          <div className="h-9 w-9 rounded-full bg-foreground/10 flex items-center justify-center shrink-0">
            <User size={16} className="text-foreground/60" />
          </div>
          <div className="flex-1">
            <p className="font-semibold text-sm">{cliente.nombre}</p>
            <p className="text-[11px] text-muted-foreground">{cliente.telefono ?? cliente.email ?? 'Sin contacto'}</p>
          </div>
          <button onClick={onQuitar}
            className="h-7 w-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors">
            <X size={13} />
          </button>
        </div>
      ) : (
        /* Buscador */
        <div className="space-y-2">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus={tienePunteroFino()}
              placeholder="Buscar por nombre o teléfono…"
              value={query}
              onChange={e => onQueryChange(e.target.value)}
              className="pl-8"
            />
          </div>

          {/* Lista de clientes — todos por defecto, se filtra al escribir */}
          <div className="rounded-xl border border-border overflow-hidden">
            {resultados.length === 0 ? (
              <div className="px-4 py-4 text-center text-xs text-muted-foreground">
                {clientes.length === 0 ? 'Aún no hay clientes registrados' : `Sin resultados para "${query}"`}
              </div>
            ) : (
              <div className="divide-y divide-border/50 max-h-52 overflow-y-auto overscroll-contain">
                {resultados.map(c => (
                  <button key={c.id} onClick={() => onSeleccionar(c)}
                    className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/50 transition-colors">
                    <div className="h-7 w-7 rounded-full bg-muted flex items-center justify-center shrink-0">
                      <User size={13} className="text-muted-foreground" />
                    </div>
                    <div>
                      <p className="text-sm font-medium">{c.nombre}</p>
                      <p className="text-[11px] text-muted-foreground">{c.telefono ?? c.email ?? '—'}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
            <div className="border-t border-border/60 p-2">
              <button onClick={onNuevo}
                className="w-full flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-foreground hover:underline transition-colors">
                Registrar nuevo cliente
              </button>
            </div>
          </div>
          {!requerido && (
            <p className="text-[11px] text-muted-foreground/60 text-center">Opcional — puedes continuar sin elegir uno y se registrará como público general</p>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Paso 3 — Pago ─────────────────────────────────────────────────────────────
function PasoPago({
  tipoVenta, onChangeTipoVenta, metodo, onChange, total, montoRecibido, onMontoRecibido,
  abonoInicialMonto, onAbonoInicialMonto, abonoInicialMetodo, onAbonoInicialMetodo,
  soloCredito = false, abonadoPrevio = 0,
}: {
  tipoVenta: TipoVenta;
  onChangeTipoVenta: (t: TipoVenta) => void;
  metodo: MetodoPago;
  onChange: (m: MetodoPago) => void;
  total: number;
  montoRecibido: string;
  onMontoRecibido: (v: string) => void;
  abonoInicialMonto: string;
  onAbonoInicialMonto: (v: string) => void;
  abonoInicialMetodo: MetodoPago;
  onAbonoInicialMetodo: (m: MetodoPago) => void;
  /** Cambio de productos de un apartado: la nota nueva también es a crédito. */
  soloCredito?: boolean;
  /** Lo que la clienta ya abonó en la nota que se reemplaza (pasa a la nueva). */
  abonadoPrevio?: number;
}) {
  const cambio = montoRecibido ? Number(montoRecibido) - total : null;
  const porPagar = Math.max(0, total - abonadoPrevio);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold">Forma de pago</h3>
        <p className="text-xs text-muted-foreground mt-0.5">
          {soloCredito ? 'La nota nueva sigue siendo un apartado (crédito).' : '¿La venta se paga de contado o a crédito?'}
        </p>
      </div>

      {!soloCredito && (
      <div className="grid grid-cols-2 gap-3">
        <button
          onClick={() => onChangeTipoVenta('contado')}
          className={cn(
            'rounded-xl border-2 px-4 py-3 text-left transition-all duration-150',
            tipoVenta === 'contado'
              ? 'border-foreground bg-foreground text-background'
              : 'border-border bg-background text-muted-foreground hover:border-foreground/30 hover:bg-muted/30',
          )}
        >
          <p className="font-semibold text-sm">Contado</p>
          <p className={cn('text-[11px] mt-0.5', tipoVenta === 'contado' ? 'text-background/70' : 'text-muted-foreground/70')}>
            Se cobra el total ahora
          </p>
        </button>
        <button
          onClick={() => onChangeTipoVenta('credito')}
          className={cn(
            'rounded-xl border-2 px-4 py-3 text-left transition-all duration-150',
            tipoVenta === 'credito'
              ? 'border-foreground bg-foreground text-background'
              : 'border-border bg-background text-muted-foreground hover:border-foreground/30 hover:bg-muted/30',
          )}
        >
          <p className="font-semibold text-sm">Crédito (abonos)</p>
          <p className={cn('text-[11px] mt-0.5', tipoVenta === 'credito' ? 'text-background/70' : 'text-muted-foreground/70')}>
            El cliente paga poco a poco
          </p>
        </button>
      </div>
      )}

      {tipoVenta === 'contado' ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {METODOS.map(m => (
            <button
              key={m.value}
              onClick={() => onChange(m.value)}
              className={cn(
                'flex flex-col items-center gap-3 rounded-xl border-2 px-5 py-7 transition-all duration-150 text-center',
                metodo === m.value
                  ? 'border-foreground bg-foreground text-background'
                  : 'border-border bg-background text-muted-foreground hover:border-foreground/30 hover:bg-muted/30',
              )}
            >
              {m.icon}
              <div>
                <p className="font-semibold text-sm">{m.label}</p>
                <p className={cn('text-[11px] mt-0.5', metodo === m.value ? 'text-background/70' : 'text-muted-foreground/70')}>
                  {m.desc}
                </p>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-border overflow-hidden">
          <div className="flex items-center gap-2 px-4 py-3 border-b border-border/60 bg-muted/30">
            <Calculator size={14} className="text-muted-foreground" />
            <span className="text-sm font-medium">{abonadoPrevio > 0 ? 'Abono de hoy (opcional)' : 'Abono inicial (opcional)'}</span>
          </div>
          <div className="px-4 py-4 space-y-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Total de la venta</span>
              <span className="font-bold tabular-nums text-base">{formatCurrency(total)}</span>
            </div>
            {abonadoPrevio > 0 && (
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Ya abonado (pasa a esta nota)</span>
                <span className="font-medium tabular-nums">−{formatCurrency(abonadoPrevio)}</span>
              </div>
            )}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">Monto que entrega ahora el cliente</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
                <input
                  type="number"
                  min={0}
                  max={porPagar}
                  step="0.50"
                  placeholder="0.00 — sin abono inicial"
                  value={abonoInicialMonto}
                  onChange={e => onAbonoInicialMonto(e.target.value)}
                  className="w-full h-9 pl-7 pr-3 text-sm rounded-lg border border-border bg-background focus:outline-none focus:ring-2 focus:ring-ring/40 tabular-nums"
                />
              </div>
            </div>

            {Number(abonoInicialMonto) > 0 && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">Método del abono inicial</label>
                <div className="grid grid-cols-3 gap-2">
                  {METODOS.map(m => (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => onAbonoInicialMetodo(m.value)}
                      className={cn(
                        'flex items-center justify-center gap-1.5 rounded-md px-2 py-2 text-xs font-medium border transition-colors',
                        abonoInicialMetodo === m.value
                          ? 'bg-foreground text-background border-foreground'
                          : 'border-border hover:bg-muted',
                      )}
                    >
                      {m.icon}
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between rounded-lg px-4 py-3 border border-border bg-muted/20 font-medium">
              <span className="text-sm text-muted-foreground">Saldo pendiente</span>
              <span className="text-lg font-bold tabular-nums">
                {formatCurrency(Math.max(0, porPagar - (Number(abonoInicialMonto) || 0)))}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Input de cambio — solo cuando la venta es de contado y el método es efectivo */}
      {tipoVenta === 'contado' && metodo === 'efectivo' && (
        <div className="rounded-xl border border-border overflow-hidden">
          <div className="flex items-center gap-2 px-4 py-3 border-b border-border/60 bg-muted/30">
            <Calculator size={14} className="text-muted-foreground" />
            <span className="text-sm font-medium">Calcular cambio</span>
          </div>
          <div className="px-4 py-4 space-y-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Total a cobrar</span>
              <span className="font-bold tabular-nums text-base">{formatCurrency(total)}</span>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">Monto que entrega el cliente</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
                <input
                  type="number"
                  min={total}
                  step="0.50"
                  placeholder={total.toFixed(2)}
                  value={montoRecibido}
                  onChange={e => onMontoRecibido(e.target.value)}
                  className="w-full h-9 pl-7 pr-3 text-sm rounded-lg border border-border bg-background focus:outline-none focus:ring-2 focus:ring-ring/40 tabular-nums"
                />
              </div>
            </div>

            {/* Botones de billetes rápidos */}
            <div>
              <p className="text-[10px] text-muted-foreground mb-2 uppercase tracking-wide font-medium">Billetes comunes</p>
              <div className="flex flex-wrap gap-1.5">
                {[20, 50, 100, 200, 500, 1000].filter(b => b >= total || b >= Math.ceil(total / 10) * 10).slice(0, 6).map(billete => (
                  <button
                    key={billete}
                    type="button"
                    onClick={() => onMontoRecibido(String(billete))}
                    className={cn(
                      'px-3 py-1 rounded-md text-xs font-medium border transition-colors tabular-nums',
                      montoRecibido === String(billete)
                        ? 'bg-foreground text-background border-foreground'
                        : 'border-border hover:bg-muted',
                    )}
                  >
                    ${billete}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => onMontoRecibido(total.toFixed(2))}
                  className={cn(
                    'px-3 py-1 rounded-md text-xs font-medium border transition-colors',
                    montoRecibido === total.toFixed(2)
                      ? 'bg-foreground text-background border-foreground'
                      : 'border-border hover:bg-muted',
                  )}
                >
                  Exacto
                </button>
              </div>
            </div>

            {/* Cambio */}
            {cambio !== null && (
              <div className={cn(
                'flex items-center justify-between rounded-lg px-4 py-3 border font-medium',
                cambio < 0
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-green-50 border-green-200 text-green-700',
              )}>
                <span className="text-sm">{cambio < 0 ? '⚠ Monto insuficiente' : 'Cambio a entregar'}</span>
                <span className="text-lg font-bold tabular-nums">
                  {cambio < 0 ? `Faltan ${formatCurrency(Math.abs(cambio))}` : formatCurrency(cambio)}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Paso 4 — Confirmar ────────────────────────────────────────────────────────
function PasoConfirmar({
  carrito, cliente, tipoVenta, metodo, abonoInicialMonto, abonadoPrevio = 0,
}: {
  carrito: ReturnType<typeof calcularCarrito>;
  cliente: Cliente | null;
  tipoVenta: TipoVenta;
  metodo: MetodoPago;
  abonoInicialMonto: string;
  abonadoPrevio?: number;
}) {
  const metodoInfo = METODOS.find(m => m.value === metodo)!;
  const abonoInicial = Math.min(Math.max(0, carrito.total - abonadoPrevio), Number(abonoInicialMonto) || 0);
  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-sm font-semibold">Resumen de la venta</h3>
        <p className="text-xs text-muted-foreground mt-0.5">Verifica los detalles antes de confirmar</p>
      </div>

      {/* Productos */}
      <div className="rounded-xl border border-border overflow-hidden">
        <div className="divide-y divide-border/50">
          {carrito.items.map(item => (
            <div key={item.producto.id} className="flex items-center justify-between px-4 py-3">
              <div>
                <p className="text-sm font-medium">{item.producto.nombre}</p>
                <p className="text-[11px] text-muted-foreground">
                  {item.cantidad} × {formatCurrency(item.precio_unitario)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm font-semibold tabular-nums">{formatCurrency(item.subtotal)}</p>
                {item.descuento_aplicado > 0 && (
                  <p className="text-[11px] text-green-700 tabular-nums">−{formatCurrency(item.descuento_aplicado)}</p>
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="px-4 py-3 border-t border-border bg-muted/20 space-y-1">
          {carrito.promocion_aplicada && (
            <div className="flex justify-between text-sm text-green-700 font-medium">
              <span>Descuento promoción</span>
              <span className="tabular-nums">−{formatCurrency(carrito.descuento_total)}</span>
            </div>
          )}
          {carrito.descuento_global_monto > 0 && (
            <div className="flex justify-between text-sm text-green-700 font-medium">
              <span>Descuento ({carrito.descuento_global_porcentaje}%)</span>
              <span className="tabular-nums">−{formatCurrency(carrito.descuento_global_monto)}</span>
            </div>
          )}
          <div className="flex justify-between font-bold text-base">
            <span>Total</span>
            <span className="tabular-nums">{formatCurrency(carrito.total)}</span>
          </div>
        </div>
      </div>

      {/* Cliente + método */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-border px-4 py-3 space-y-1">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70">Cliente</p>
          <div className="flex items-center gap-2">
            <User size={13} className="text-muted-foreground shrink-0" />
            <p className="text-sm font-medium">{cliente?.nombre ?? 'Público general'}</p>
          </div>
        </div>
        <div className="rounded-xl border border-border px-4 py-3 space-y-1">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70">
            {tipoVenta === 'credito' ? 'Forma de pago' : 'Método de pago'}
          </p>
          <div className="flex items-center gap-2">
            {tipoVenta === 'credito' ? (
              <p className="text-sm font-medium">Crédito (abonos)</p>
            ) : (
              <>
                <span className="text-muted-foreground">{metodoInfo.icon}</span>
                <p className="text-sm font-medium">{metodoInfo.label}</p>
              </>
            )}
          </div>
        </div>
      </div>

      {tipoVenta === 'credito' && (
        <div className="rounded-xl border border-border px-4 py-3 space-y-2">
          {abonadoPrevio > 0 && (
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Ya abonado (de la nota anterior)</span>
              <span className="font-medium tabular-nums">{formatCurrency(abonadoPrevio)}</span>
            </div>
          )}
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">{abonadoPrevio > 0 ? 'Abono de hoy' : 'Abono inicial'}</span>
            <span className="font-medium tabular-nums">{formatCurrency(abonoInicial)}</span>
          </div>
          <div className="flex justify-between text-sm font-semibold">
            <span>Saldo pendiente</span>
            <span className="tabular-nums">{formatCurrency(Math.max(0, carrito.total - abonadoPrevio - abonoInicial))}</span>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Pantalla de éxito ─────────────────────────────────────────────────────────
function PantallaExito({
  folio, ventaId, carrito, cliente, tipoVenta, metodo, saldoPendiente, onNueva, folioSustituido = null, onVerNota, tokenNota,
}: {
  folio: string;
  ventaId: number;
  carrito: ReturnType<typeof calcularCarrito>;
  cliente: Cliente | null;
  tipoVenta: TipoVenta;
  metodo: MetodoPago;
  saldoPendiente: number;
  onNueva: () => void;
  folioSustituido?: string | null;
  onVerNota?: () => void;
  tokenNota: string;
}) {
  const metodoInfo = METODOS.find(m => m.value === metodo)!;
  return (
    <div className="max-w-lg mx-auto space-y-6 py-4">
      {/* Check */}
      <div className="flex flex-col items-center gap-3 py-4 text-center">
        <div className="h-14 w-14 rounded-full bg-green-100 flex items-center justify-center">
          <CheckCircle2 size={30} className="text-green-600" />
        </div>
        <div>
          <h2 className="text-xl font-bold">{folioSustituido ? '¡Productos cambiados!' : '¡Venta registrada!'}</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Folio: <span className="font-mono font-semibold text-foreground">{folio}</span>
          </p>
          {folioSustituido && (
            <p className="text-xs text-muted-foreground mt-1">
              Reemplaza a la nota <span className="font-mono">{folioSustituido}</span>, que quedó cancelada.
            </p>
          )}
        </div>
      </div>

      {/* Detalles */}
      <div className="rounded-xl border border-border overflow-hidden">
        <div className="divide-y divide-border/50">
          {carrito.items.map(item => (
            <div key={item.producto.id} className="flex items-center justify-between px-4 py-2.5">
              <div>
                <p className="text-sm font-medium">{item.producto.nombre}</p>
                <p className="text-[11px] text-muted-foreground">{item.cantidad} × {formatCurrency(item.precio_unitario)}</p>
              </div>
              <p className="text-sm font-semibold tabular-nums">{formatCurrency(item.subtotal)}</p>
            </div>
          ))}
        </div>
        <div className="px-4 py-3 border-t border-border bg-muted/20 space-y-1">
          {carrito.promocion_aplicada && (
            <div className="flex justify-between text-sm text-green-700 font-medium">
              <span>Descuento promoción</span>
              <span className="tabular-nums">−{formatCurrency(carrito.descuento_total)}</span>
            </div>
          )}
          {carrito.descuento_global_monto > 0 && (
            <div className="flex justify-between text-sm text-green-700 font-medium">
              <span>Descuento ({carrito.descuento_global_porcentaje}%)</span>
              <span className="tabular-nums">−{formatCurrency(carrito.descuento_global_monto)}</span>
            </div>
          )}
          <div className="flex justify-between font-bold text-lg">
            <span>{tipoVenta === 'credito' ? 'Total de la venta' : 'Total cobrado'}</span>
            <span className="tabular-nums">{formatCurrency(carrito.total)}</span>
          </div>
        </div>
      </div>

      {tipoVenta === 'credito' && (
        <div className={cn(
          'flex items-center justify-between rounded-lg px-4 py-3 border font-medium',
          saldoPendiente > 0 ? 'bg-amber-50 border-amber-200 text-amber-700' : 'bg-green-50 border-green-200 text-green-700',
        )}>
          <span className="text-sm">
            {saldoPendiente > 0 ? 'Saldo pendiente' : folioSustituido ? 'Liquidada' : 'Liquidada con el abono inicial'}
          </span>
          {saldoPendiente > 0 && <span className="text-lg font-bold tabular-nums">{formatCurrency(saldoPendiente)}</span>}
        </div>
      )}

      {/* Info */}
      <div className="grid grid-cols-2 gap-3 text-sm">
        <div className="rounded-xl border border-border px-4 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70 mb-1">Cliente</p>
          <p className="font-medium">{cliente?.nombre ?? 'Público general'}</p>
        </div>
        <div className="rounded-xl border border-border px-4 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70 mb-1">
            {tipoVenta === 'credito' ? 'Forma de pago' : 'Método'}
          </p>
          {tipoVenta === 'credito' ? (
            <p className="font-medium">Crédito (abonos)</p>
          ) : (
            <div className="flex items-center gap-1.5">
              <span className="text-muted-foreground [&_svg]:size-3">{metodoInfo.icon}</span>
              <p className="font-medium">{metodoInfo.label}</p>
            </div>
          )}
        </div>
      </div>

      {/* Mandarle la nota a la clienta */}
      <CompartirNota
        token={tokenNota}
        clienteNombre={cliente?.nombre}
        telefono={cliente?.telefono}
        esApartado={tipoVenta === 'credito'}
        className="flex-col sm:flex-row [&>button]:w-full sm:[&>button]:w-auto sm:[&>button]:flex-1"
        botonClassName="h-10"
      />

      {/* Acciones */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <a
          href={`/api/pdf/${ventaId}`}
          target="_blank"
          className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg border border-border px-4 py-2.5 text-sm font-medium hover:bg-muted transition-colors"
        >
          <FileDown size={15} />
          Descargar PDF
        </a>
        {folioSustituido && onVerNota ? (
          <Button variant="default" size={'lg'} className="flex-1 h-10" onClick={onVerNota}>
            Ver nota nueva
          </Button>
        ) : (
          <Button variant="default" size={'lg'} className="flex-1 h-10" onClick={onNueva}>
            <Plus size={13} />
            Nueva venta
          </Button>
        )}
      </div>
    </div>
  );
}

// ─── Formulario rápido de nuevo cliente ────────────────────────────────────────
function NuevoClienteModal({
  open, onClose, onCreado,
}: {
  open: boolean;
  onClose: () => void;
  onCreado: (c: Cliente) => void;
}) {
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, reset, formState: { errors } } = useForm<ClienteFormValues>({
    resolver: zodResolver(clienteSchema),
    defaultValues: { nombre: '', telefono: '', email: '' },
  });

  function onSubmit(data: ClienteFormValues) {
    startTransition(async () => {
      const r = await crearCliente(data);
      if (r?.error) { toast.error(r.error); return; }
      const nuevo: Cliente = {
        id: r.id!, nombre: data.nombre,
        telefono: data.telefono || null, email: data.email || null,
        creado_at: new Date().toISOString(),
      };
      reset();
      onCreado(nuevo);
      toast.success('Cliente registrado.');
    });
  }

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-sm p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-5 pt-5 pb-3 border-b border-border/60">
          <DialogTitle className="text-sm font-semibold">Nuevo cliente</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col">
          <div className="px-5 py-4 space-y-3">
            <FormField label="Nombre completo" placeholder="Ej. María García"
              error={errors.nombre?.message} autoFocus {...register('nombre')} />
            <FormField label="Teléfono" hint="opcional" placeholder="55 1234 5678"
              error={errors.telefono?.message} {...register('telefono')} />
            <FormField label="Email" hint="opcional" type="email" placeholder="correo@ejemplo.com"
              error={errors.email?.message} {...register('email')} />
          </div>
          <div className="flex justify-end gap-2 px-5 pb-4 border-t border-border/60 pt-3">
            <Button type="button" variant="ghost" onClick={onClose}><X size={13} /> Cancelar</Button>
            <Button type="submit" variant="default" disabled={pending}>
              {pending ? 'Guardando…' : 'Crear cliente'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Tarjeta de producto (grilla del buscador) ─────────────────────────────────
function TarjetaProducto({ p, enCarrito, onClick }: {
  p: Producto;
  /** Piezas de este producto que ya están en el carrito. */
  enCarrito: number;
  onClick: () => void;
}) {
  const precio = p.precio_descuento ?? p.precio;
  const stock  = Number(p.stock ?? 0);
  const sinStock = stock <= 0;
  return (
    <button
      onClick={onClick}
      disabled={sinStock}
      className={cn(
        'group flex flex-col text-left rounded-xl border bg-background overflow-hidden transition-all',
        enCarrito > 0 ? 'border-foreground' : 'border-border',
        sinStock
          ? 'opacity-50 cursor-not-allowed'
          : 'hover:border-foreground/30 hover:shadow-md cursor-pointer',
      )}
    >
      {/* Imagen */}
      <div className="relative aspect-square w-full bg-muted overflow-hidden">
        {p.imagen_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={p.imagen_url}
            alt={p.nombre}
            className="w-full h-full object-cover transition-transform group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <Package size={28} className="text-muted-foreground/40" />
          </div>
        )}
        <Badge
          variant={sinStock ? 'destructive' : 'outline'}
          className={cn(
            'absolute top-2 right-2 text-[10px] h-5 px-1.5 shadow-sm',
            !sinStock && 'bg-background/90 backdrop-blur-sm',
          )}
        >
          {sinStock ? 'Sin stock' : `${stock} disp.`}
        </Badge>
        {p.precio_descuento != null && (
          <Badge className="absolute top-2 left-2 text-[10px] h-5 px-1.5 bg-green-600 text-white border-transparent shadow-sm">
            Oferta
          </Badge>
        )}
        {enCarrito > 0 && (
          <Badge className="absolute bottom-2 right-2 text-[10px] h-5 px-1.5 shadow-sm tabular-nums">
            {enCarrito} en el carrito
          </Badge>
        )}
      </div>

      {/* Info */}
      <div className="flex-1 flex flex-col gap-1 px-3 py-2.5">
        <p className="text-sm font-medium leading-snug line-clamp-2 min-h-[2.5em]">{p.nombre}</p>
        <span className="text-[11px] font-mono text-muted-foreground">{p.sku}</span>
        <div className="mt-auto pt-1 flex items-baseline gap-1.5">
          <span className="text-base font-bold tabular-nums">{formatCurrency(precio)}</span>
          {p.precio_descuento != null && (
            <span className="text-[11px] text-muted-foreground line-through tabular-nums">
              {formatCurrency(p.precio)}
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

// ─── Modal buscador de productos ───────────────────────────────────────────────
const PRODUCTOS_POR_PAGINA = 15;

function BuscadorProductos({
  open, onClose, onAgregar, enCarrito, ajustarStock,
}: {
  open: boolean;
  onClose: () => void;
  /** Agrega una pieza. El buscador se queda abierto para seguir agregando. */
  onAgregar: (p: Producto) => void;
  /** Piezas en el carrito por id de producto. */
  enCarrito: Map<number, number>;
  /** Cambio de productos: suma al stock las piezas que ya tiene apartadas la nota. */
  ajustarStock?: (p: Producto) => Producto;
}) {
  const [query, setQuery]     = useState('');
  const [page, setPage]       = useState(0); // 0-indexed, para PaginationControls
  const [items, setItems]     = useState<Producto[]>([]);
  const [total, setTotal]     = useState(0);
  const [buscando, setBuscando] = useState(false);

  const cargar = useCallback(async (q: string, p: number) => {
    setBuscando(true);
    const r = await listarProductosPOS(q, p + 1, PRODUCTOS_POR_PAGINA);
    setItems(ajustarStock ? r.items.map(ajustarStock) : r.items);
    setTotal(r.total);
    setBuscando(false);
  }, [ajustarStock]);

  // Carga la lista al abrir el modal, al cambiar de página, y (con un pequeño
  // debounce) al escribir en el buscador — así siempre hay algo que elegir,
  // con o sin texto de búsqueda.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => cargar(query, page), query ? 250 : 0);
    return () => clearTimeout(t);
  }, [open, query, page, cargar]);

  function handleQuery(q: string) {
    setQuery(q);
    setPage(0);
  }

  const inputRef = useRef<HTMLInputElement>(null);
  const piezas = Array.from(enCarrito.values()).reduce((s, n) => s + n, 0);

  function seleccionar(p: Producto) {
    onAgregar(p);
    // Deja el texto seleccionado: lo siguiente que se escriba reemplaza la búsqueda anterior.
    if (tienePunteroFino()) inputRef.current?.select();
  }

  function cerrar() {
    setQuery('');
    setPage(0);
    onClose();
  }

  const totalPages = Math.max(1, Math.ceil(total / PRODUCTOS_POR_PAGINA));

  return (
    <DialogPrimitive.Root open={open} onOpenChange={v => { if (!v) cerrar(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/30 backdrop-blur-sm duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Popup
          className={cn(
            'fixed top-1/2 left-1/2 z-50 -translate-x-1/2 -translate-y-1/2',
            'w-[96vw] max-w-[1000px] max-h-[85dvh]',
            'flex flex-col overflow-hidden rounded-2xl bg-popover text-popover-foreground shadow-2xl ring-1 ring-foreground/10 outline-none',
            'duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
          )}
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4 border-b border-border/60 shrink-0">
            <div className="flex-1 min-w-0">
              <DialogPrimitive.Title className="text-lg font-semibold">Agregar producto</DialogPrimitive.Title>
              <p className="text-xs text-muted-foreground mt-0.5">
                Busca por nombre o SKU, o navega el catálogo completo
              </p>
              <div className="relative mt-3 max-w-md">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={inputRef}
                  autoFocus={tienePunteroFino()}
                  placeholder="Nombre o SKU del producto…"
                  value={query}
                  onChange={e => handleQuery(e.target.value)}
                  className="pl-10 h-11 text-base"
                />
              </div>
            </div>
            <DialogPrimitive.Close
              render={<Button variant="ghost" size="icon" className="shrink-0" />}
            >
              <X size={16} />
              <span className="sr-only">Cerrar</span>
            </DialogPrimitive.Close>
          </div>

          {/* Resultados */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-5 bg-muted/10">
            {buscando ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 xl:grid-cols-5 gap-4">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="rounded-xl border border-border overflow-hidden animate-pulse">
                    <div className="aspect-square bg-muted" />
                    <div className="px-3 py-2.5 space-y-2">
                      <div className="h-3 bg-muted rounded w-4/5" />
                      <div className="h-3 bg-muted rounded w-2/5" />
                      <div className="h-4 bg-muted rounded w-1/2 mt-1" />
                    </div>
                  </div>
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center gap-2 text-muted-foreground">
                <Package size={36} className="opacity-30" />
                <p className="text-sm font-medium">
                  {query ? `Sin resultados para "${query}"` : 'No hay productos en el catálogo'}
                </p>
                {query && <p className="text-xs text-muted-foreground/70">Intenta con otro nombre o SKU</p>}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                {items.map(p => (
                  <TarjetaProducto key={p.id} p={p} enCarrito={enCarrito.get(p.id) ?? 0} onClick={() => seleccionar(p)} />
                ))}
              </div>
            )}
          </div>

          {/* Paginación */}
          {totalPages > 1 && (
            <div className="px-6 py-3.5 border-t border-border/60 shrink-0">
              <PaginationControls
                page={page}
                totalPages={totalPages}
                total={total}
                pageSize={PRODUCTOS_POR_PAGINA}
                hasPrev={page > 0}
                hasNext={page < totalPages - 1}
                onPrev={() => setPage(p => Math.max(0, p - 1))}
                onNext={() => setPage(p => Math.min(totalPages - 1, p + 1))}
              />
            </div>
          )}

          {/* Contador: el buscador no se cierra solo al agregar */}
          <div className="flex items-center justify-between gap-4 px-6 py-3.5 border-t border-border/60 shrink-0">
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {piezas === 0 ? 'Carrito vacío' : `${piezas} ${piezas === 1 ? 'pieza' : 'piezas'} en el carrito`}
            </p>
            <Button type="button" onClick={cerrar}>Listo</Button>
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

// ─── Componente principal ──────────────────────────────────────────────────────
export default function NuevaVentaClient({
  sesionCajaId, clientesIniciales, productosIniciales, sustituir = null,
}: {
  sesionCajaId: number;
  clientesIniciales: Cliente[];
  productosIniciales: Producto[];
  /** Cambiar productos de un apartado: arranca con los productos y la clienta de esa nota. */
  sustituir?: NotaParaSustituir | null;
}) {
  const router = useRouter();

  // Estado wizard
  const [paso, setPaso]           = useState(1);
  const [lineas, setLineas]       = useState<LineaCarrito[]>(() => sustituir?.lineas ?? []);
  const [productosConDescuento, setProductosConDescuento] = useState<Set<number>>(
    () => new Set(sustituir?.productosConDescuento ?? []));
  const [descuentoGlobalPct, setDescuentoGlobalPct] = useState<DescuentoGlobal>(sustituir?.descuento_porcentaje ?? null);
  const [cliente, setCliente]     = useState<Cliente | null>(sustituir?.cliente ?? null);
  const [tipoVenta, setTipoVenta] = useState<TipoVenta>(sustituir ? 'credito' : 'contado');
  const [metodo, setMetodo]       = useState<MetodoPago>('efectivo');
  const [montoRecibido, setMontoRecibido] = useState<string>('');
  const [abonoInicialMonto, setAbonoInicialMonto]   = useState<string>('');
  const [abonoInicialMetodo, setAbonoInicialMetodo] = useState<MetodoPago>('efectivo');
  const [exitosa, setExitosa]     = useState<VentaExitosa | null>(null);
  const [pending, startTransition] = useTransition();
  // Clave de esta venta: se repite en cada reintento para no registrarla dos veces.
  const [clave, setClave] = useState(nuevaClaveOperacion);
  // Se perdió la respuesta: no se sabe si quedó guardada. Mientras tanto no se puede editar.
  const [incierta, setIncierta] = useState(false);

  // Buscador de productos (modal)
  const [modalProductos, setModalProductos] = useState(false);

  // Buscador de clientes (inline) — la lista completa se filtra en el momento,
  // sin ida y vuelta al servidor (ver PasoCliente).
  const [clientes, setClientes]                 = useState<Cliente[]>(clientesIniciales);
  const [clienteQuery, setClienteQuery]         = useState('');
  const [modalNuevoCliente, setModalNuevoCliente] = useState(false);

  const carrito = calcularCarrito(lineas, productosConDescuento, descuentoGlobalPct);
  const candidatosDescuento = calcularCandidatosDescuento(lineas);

  // Cambio de productos: lo ya abonado pasa a la nota nueva, así que su total no puede ser menor.
  const abonadoPrevio = sustituir?.abonado ?? 0;
  const faltaParaAbonado = sustituir
    ? Math.round((abonadoPrevio + (Number(abonoInicialMonto) || 0) - carrito.total) * 100) / 100
    : 0;
  // Las piezas que tiene apartadas la nota vieja regresan al stock al confirmar el cambio.
  const apartadas = sustituir?.apartadas;
  const ajustarStock = useCallback((p: Producto): Producto => {
    const extra = apartadas?.[p.id] ?? 0;
    return extra > 0 ? { ...p, stock: Number(p.stock ?? 0) + extra } : p;
  }, [apartadas]);

  // ── Carrito ────────────────────────────────────────────────────────────────
  function agregarProducto(producto: Producto) {
    const p = ajustarStock(producto);
    const stock = Number(p.stock ?? 0);
    setLineas(prev => {
      const idx = prev.findIndex(l => l.producto.id === p.id);
      if (idx >= 0) {
        if (prev[idx].cantidad >= stock) {
          toast.error(`Solo hay ${stock} disponibles de "${p.nombre}".`);
          return prev;
        }
        const next = [...prev];
        next[idx] = { ...next[idx], cantidad: next[idx].cantidad + 1 };
        return next;
      }
      if (stock <= 0) {
        toast.error(`"${p.nombre}" no tiene stock disponible.`);
        return prev;
      }
      return [...prev, { producto: p, cantidad: 1 }];
    });
  }

  function cambiarCantidad(id: number, delta: number) {
    setLineas(prev =>
      prev.map(l => {
        if (l.producto.id !== id) return l;
        const stock = Number(l.producto.stock ?? 0);
        const nueva = l.cantidad + delta;
        if (delta > 0 && nueva > stock) {
          toast.error(`Solo hay ${stock} disponibles de "${l.producto.nombre}".`);
          return l;
        }
        return { ...l, cantidad: Math.max(1, nueva) };
      })
    );
  }

  function eliminarLinea(id: number) {
    setLineas(prev => prev.filter(l => l.producto.id !== id));
    setProductosConDescuento(prev => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  function toggleDescuentoProducto(id: number) {
    setProductosConDescuento(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  // ── Confirmar venta ────────────────────────────────────────────────────────
  function confirmar() {
    const abonoInicial = tipoVenta === 'credito' && Number(abonoInicialMonto) > 0
      ? { monto: Number(abonoInicialMonto), metodo_pago: abonoInicialMetodo }
      : null;
    startTransition(async () => {
      const r = await procesarVenta({
        clave,
        lineas: lineas.map(l => ({ producto_id: l.producto.id, cantidad: l.cantidad })),
        totalEsperado:  carrito.total,
        tipo_venta:     tipoVenta,
        metodo_pago:    tipoVenta === 'contado' ? metodo : undefined,
        cliente_id:     cliente?.id ?? null,
        sesion_caja_id: sesionCajaId,
        productosConDescuento: Array.from(productosConDescuento),
        descuentoGlobalPorcentaje: descuentoGlobalPct,
        abonoInicial,
        sustituyeA: sustituir?.id ?? null,
      }).catch(() => null);
      if (!r || r.incierto) { setIncierta(true); return; }
      setIncierta(false);
      if (r.error !== undefined) {
        toast.error(r.error);
        // Cambió un precio a media captura: el resumen se actualiza para revisarlo antes de cobrar.
        if (r.preciosActuales) {
          const actuales = new Map(r.preciosActuales.map(p => [p.id, p]));
          setLineas(prev => prev.map(l => ({ ...l, producto: { ...l.producto, ...actuales.get(l.producto.id) } })));
          setMontoRecibido('');
        }
        return;
      }
      const saldoPendiente = tipoVenta === 'credito'
        ? Math.max(0, carrito.total - abonadoPrevio - (abonoInicial?.monto ?? 0)) : 0;
      setExitosa({
        ventaId: r.ventaId, folio: r.folio, tipoVenta, saldoPendiente,
        folioSustituido: r.folioSustituido, tokenNota: r.tokenNota,
      });
    });
  }

  // ── Reset ──────────────────────────────────────────────────────────────────
  function nuevaVenta() {
    setClave(nuevaClaveOperacion());
    setPaso(1);
    setLineas([]);
    setProductosConDescuento(new Set());
    setDescuentoGlobalPct(null);
    setCliente(null);
    setTipoVenta('contado');
    setMetodo('efectivo');
    setMontoRecibido('');
    setAbonoInicialMonto('');
    setAbonoInicialMetodo('efectivo');
    setExitosa(null);
    setClienteQuery('');
  }

  // ── Validación por paso ────────────────────────────────────────────────────
  // Lo que impide cobrar, dicho en el paso de pago y no hasta confirmar.
  const porPagar = Math.max(0, centavos(carrito.total) - centavos(abonadoPrevio));
  const faltaCliente = tipoVenta === 'credito' && !cliente;
  const errorPago =
    faltaCliente
      ? 'Una venta a crédito necesita un cliente.'
    : tipoVenta === 'credito' && Number(abonoInicialMonto) < 0
      ? 'El abono no puede ser negativo.'
    : tipoVenta === 'credito' && centavos(Number(abonoInicialMonto)) > porPagar
      ? `El abono es mayor a lo que falta por pagar (${formatCurrency(porPagar / 100)}).`
    : tipoVenta === 'contado' && metodo === 'efectivo' && montoRecibido !== '' && centavos(Number(montoRecibido)) < centavos(carrito.total)
      ? 'El efectivo recibido no alcanza para el total. Corrige el monto o déjalo vacío.'
    : null;
  const puedeSiguiente =
    (paso === 1 && lineas.length > 0) ||
    (paso === 2 && (tipoVenta !== 'credito' || cliente !== null)) ||
    (paso === 3 && errorPago === null) ||
    paso === 4;

  // ── Pantalla éxito ─────────────────────────────────────────────────────────
  if (exitosa) {
    return (
      <div className="max-w-2xl mx-auto">
        <PantallaExito
          folio={exitosa.folio}
          ventaId={exitosa.ventaId}
          carrito={carrito}
          cliente={cliente}
          tipoVenta={exitosa.tipoVenta}
          metodo={metodo}
          saldoPendiente={exitosa.saldoPendiente}
          onNueva={nuevaVenta}
          folioSustituido={exitosa.folioSustituido}
          onVerNota={() => router.push(`/ventas/${exitosa.ventaId}`)}
          tokenNota={exitosa.tokenNota}
        />
      </div>
    );
  }

  // ── Wizard ─────────────────────────────────────────────────────────────────
  return (
    <div className="max-w-2xl space-y-6 mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">

          <div>
            <h1 className="text-lg font-semibold leading-tight">{sustituir ? 'Cambiar productos' : 'Nueva venta'}</h1>
            <p className="text-xs text-muted-foreground mt-0.5">Paso {paso} de {PASOS.length}</p>
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={() => router.push(sustituir ? `/ventas/${sustituir.id}` : '/ventas')}>
          <X size={13} />
          Cancelar
        </Button>
      </div>

      {sustituir && (
        <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3">
          <Replace size={16} className="shrink-0 mt-0.5 text-muted-foreground" />
          <div className="text-sm space-y-0.5">
            <p>
              Cambiando los productos de la nota <span className="font-mono font-semibold">{sustituir.folio}</span>
              {' '}(total anterior {formatCurrency(sustituir.total)}).
            </p>
            <p className="text-xs text-muted-foreground">
              Quita o agrega productos. Al confirmar, esa nota se cancela, sus piezas regresan al inventario
              {abonadoPrevio > 0 && <> y lo ya abonado (<b>{formatCurrency(abonadoPrevio)}</b>) pasa a la nota nueva</>}.
            </p>
            {faltaParaAbonado > 0 && (
              <p className="text-xs font-medium text-red-600">
                El total nuevo es menor a lo ya abonado: faltan {formatCurrency(faltaParaAbonado)} en productos.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Stepper */}
      <Stepper paso={paso} />

      {/* Contenido del paso */}
      <div className="min-h-[360px]">
        {paso === 1 && (
          <PasoProductos
            lineas={lineas}
            carrito={carrito}
            candidatosDescuento={candidatosDescuento}
            productosConDescuento={productosConDescuento}
            descuentoGlobalPct={descuentoGlobalPct}
            onAbrirBuscador={() => setModalProductos(true)}
            onCantidad={cambiarCantidad}
            onEliminar={eliminarLinea}
            onToggleDescuento={toggleDescuentoProducto}
            onSetDescuentoGlobal={setDescuentoGlobalPct}
          />
        )}
        {paso === 2 && (
          <PasoCliente
            cliente={cliente}
            query={clienteQuery}
            clientes={clientes}
            requerido={tipoVenta === 'credito'}
            onQueryChange={setClienteQuery}
            onSeleccionar={c => { setCliente(c); setClienteQuery(''); }}
            onQuitar={() => setCliente(null)}
            onNuevo={() => setModalNuevoCliente(true)}
          />
        )}
        {paso === 3 && (
          <PasoPago
            tipoVenta={tipoVenta}
            onChangeTipoVenta={setTipoVenta}
            metodo={metodo}
            onChange={m => { setMetodo(m); setMontoRecibido(''); }}
            total={carrito.total}
            montoRecibido={montoRecibido}
            onMontoRecibido={setMontoRecibido}
            abonoInicialMonto={abonoInicialMonto}
            onAbonoInicialMonto={setAbonoInicialMonto}
            abonoInicialMetodo={abonoInicialMetodo}
            onAbonoInicialMetodo={setAbonoInicialMetodo}
            soloCredito={sustituir != null}
            abonadoPrevio={abonadoPrevio}
          />
        )}
        {paso === 4 && (
          <PasoConfirmar
            carrito={carrito}
            cliente={cliente}
            tipoVenta={tipoVenta}
            metodo={metodo}
            abonoInicialMonto={abonoInicialMonto}
            abonadoPrevio={abonadoPrevio}
          />
        )}
      </div>

      {incierta && (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-800">
          <TriangleAlert size={16} className="shrink-0 mt-0.5" />
          <div className="text-sm space-y-0.5">
            <p className="font-medium">No sabemos si la venta se guardó: se perdió la conexión.</p>
            <p className="text-xs">
              Presiona <b>Reintentar</b>. Si ya se había guardado, no se duplica. No recargues ni captures la venta
              otra vez; si sigue fallando, búscala primero en Ventas.
            </p>
          </div>
        </div>
      )}

      {paso >= 3 && errorPago && !incierta && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <p>{errorPago}</p>
          {faltaCliente && (
            <Button variant="outline" size="sm" onClick={() => setPaso(2)} disabled={pending}>Elegir cliente</Button>
          )}
        </div>
      )}

      {/* Navegación */}
      <div className="flex items-center justify-between border-t border-border pt-4">
        <Button variant="outline" onClick={() => setPaso(p => p - 1)} disabled={paso === 1 || pending || incierta}>
          <ArrowLeft size={13} />
          Anterior
        </Button>

        <div className="flex items-center gap-1.5">
          {PASOS.map(p => (
            <div key={p.n} className={cn(
              'h-1.5 rounded-full transition-all duration-200',
              paso === p.n ? 'w-6 bg-foreground' : 'w-1.5 bg-border',
            )} />
          ))}
        </div>

        {paso < 4 ? (
          <Button variant="default" onClick={() => setPaso(p => p + 1)} disabled={!puedeSiguiente}>
            Siguiente
            <ArrowRight size={13} />
          </Button>
        ) : (
          <Button variant="default" onClick={confirmar} disabled={pending || lineas.length === 0 || faltaParaAbonado > 0 || (errorPago !== null && !incierta)}>
            {pending ? 'Procesando…' : incierta ? 'Reintentar' : sustituir ? 'Confirmar cambio' : 'Confirmar venta'}
          </Button>
        )}
      </div>

      {/* Modales */}
      <BuscadorProductos
        open={modalProductos}
        onClose={() => setModalProductos(false)}
        onAgregar={agregarProducto}
        enCarrito={new Map(lineas.map(l => [l.producto.id, l.cantidad]))}
        ajustarStock={sustituir ? ajustarStock : undefined}
      />
      <NuevoClienteModal
        open={modalNuevoCliente}
        onClose={() => setModalNuevoCliente(false)}
        onCreado={c => { setClientes(prev => [...prev, c]); setCliente(c); setModalNuevoCliente(false); }}
      />
    </div>
  );
}
