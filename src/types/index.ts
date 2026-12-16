export type Rol = 'admin' | 'vendedor';

export interface Usuario {
  id: number;
  nombre: string;
  email: string;
  rol: Rol;
  activo: number; // TINYINT(1): 0 o 1
  creado_at: string;
}

export interface Cliente {
  id: number;
  nombre: string;
  telefono: string | null;
  email: string | null;
  creado_at: string;
}

export interface Categoria {
  id: number;
  nombre: string;
}

export interface Marca {
  id: number;
  nombre: string;
}

export interface Coleccion {
  id: number;
  nombre: string;
  deleted_at: string | null;
  creado_at: string;
}

export interface Producto {
  id: number;
  sku: string;
  nombre: string;
  precio: number;
  precio_descuento: number | null;
  descripcion: string | null;
  imagen_url: string | null;
  categoria_id: number | null;
  marca_id: number | null;
  coleccion_id: number | null;
  activo: number; // TINYINT(1): 0 o 1
  creado_at: string;
  // joins opcionales
  categoria_nombre?: string;
  marca_nombre?: string;
  coleccion_nombre?: string;
  stock?: number;
  /** Última entrada de inventario (solo en getProductos); null si nunca tuvo. */
  ultima_entrada_at?: string | null;
  ultima_entrada_referencia?: string | null;
}

export interface MovimientoInventario {
  id: number;
  producto_id: number;
  tipo: 'entrada' | 'salida';
  motivo: 'venta' | 'devolucion' | 'compra' | 'ajuste';
  cantidad: number;
  usuario_id: number;
  referencia: string | null;
  notas: string | null;
  creado_at: string;
  producto_nombre?: string;
  usuario_nombre?: string;
}

export interface SesionCaja {
  id: number;
  usuario_id: number;
  fecha_apertura: string;
  fecha_cierre: string | null;
  saldo_inicial: number;
  saldo_final_esperado: number | null;
  saldo_final_declarado: number | null;
  diferencia: number | null;
  estado: 'abierta' | 'cerrada';
  /** Migración 011. Quién hizo el corte; NULL si sigue abierta o es anterior a la migración. */
  cerrada_por?: number | null;
}

export interface Venta {
  id: number;
  folio: string;
  cliente_id: number | null;
  usuario_id: number;
  sesion_caja_id: number;
  tipo_venta: 'contado' | 'credito';
  /**
   * Migración 008. 'cancelada' = nota cancelada o sustituida por otra: queda en el historial,
   * pero no cuenta como vendida ni como cuenta por cobrar. Sus abonos (si no se movieron a la
   * nota nueva) sí siguen contando como dinero cobrado.
   */
  estado: 'activa' | 'cancelada';
  cancelada_at: string | null;
  cancelada_por: number | null;
  motivo_cancelacion: string | null;
  /** Nota nueva que reemplazó a esta al cambiarle los productos. */
  sustituida_por: number | null;
  /** Nota que esta reemplaza. */
  sustituye_a: number | null;
  total: number;
  descuento_porcentaje: number | null;
  descuento_monto: number;
  metodo_pago: 'efectivo' | 'transferencia' | 'tarjeta' | null;
  creado_at: string;
  /** Migración 009: evita duplicar la venta si se reintenta (ver lib/clave-operacion.ts). */
  clave_operacion: string | null;
  /** Fecha del abono más reciente (migración 007, la mantienen triggers en `abonos`); null sin abonos. */
  ultimo_abono: string | null;
  cliente_nombre?: string;
  usuario_nombre?: string;
  // solo en getVentaDetalle
  cliente_telefono?: string | null;
  cancelada_por_nombre?: string | null;
  sustituida_por_folio?: string | null;
  sustituye_a_folio?: string | null;
  detalles?: DetalleVenta[];
  // solo presentes cuando la consulta los calcula
  saldo_pendiente?: number;
  /** Lo abonado el día del último abono (solo en lib/ventas-consultas.ts). */
  abonado_ultimo_dia?: number;
  abonos?: Abono[];
}

export interface Abono {
  id: number;
  venta_id: number;
  /** 'devolucion' = dinero que se le regresó a la clienta al cancelar la nota (monto negativo). */
  tipo: 'abono' | 'devolucion';
  monto: number;
  metodo_pago: 'efectivo' | 'transferencia' | 'tarjeta';
  usuario_id: number;
  sesion_caja_id: number;
  creado_at: string;
  clave_operacion: string | null;
  usuario_nombre?: string;
}

export interface DetalleVenta {
  id: number;
  venta_id: number;
  producto_id: number;
  cantidad: number;
  precio_unitario: number;
  descuento_aplicado: number;
  subtotal: number;
  producto_nombre?: string;
  producto_sku?: string;
  /** Foto del producto (solo en getVentaDetalle). */
  producto_imagen_url?: string | null;
}

// ---- POS carrito ----
export interface ItemCarrito {
  producto: Producto;
  cantidad: number;
  precio_unitario: number;
  descuento_aplicado: number;
  subtotal: number;
}

export interface ResultadoCarrito {
  items: ItemCarrito[];
  subtotal: number;
  total: number;
  descuento_total: number;
  promocion_aplicada: boolean;
  descuento_global_porcentaje: number | null;
  descuento_global_monto: number;
}
