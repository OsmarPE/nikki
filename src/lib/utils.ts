import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Pesos a centavos enteros. Para comparar o restar dinero: con decimales, 200.20 - 100 = 100.19999… */
export const centavos = (n: number) => Math.round(Number(n) * 100);

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(amount);
}

// ─── Zona horaria de la app ───────────────────────────────────────────────────
const TZ = 'America/Mexico_City';

/**
 * Convierte cualquier valor de fecha proveniente de MySQL a un objeto Date.
 *
 * mysql2 sin `dateStrings: true` convierte DATETIME/TIMESTAMP a objetos Date
 * usando la zona del pool (`timezone: '+00:00'`), por lo que ya llegan en UTC.
 *
 * Cuando sí llegan como string (ej. columnas calculadas, DATE_FORMAT, etc.)
 * pueden venir sin sufijo 'Z', así que los normalizamos.
 */
export function parseMySQL(value: Date | string | null | undefined): Date {
  if (!value) return new Date(NaN);

  // mysql2 ya lo convirtió a Date correctamente (UTC)
  if (value instanceof Date) return value;

  // String con offset explícito → parsear directo
  if (/Z$|[+-]\d{2}:\d{2}$/.test(value)) return new Date(value);

  // String de MySQL sin zona ("2024-11-01 14:30:00" o "2024-11-01T14:30:00")
  // El pool usa timezone '+00:00' → estos valores son UTC, añadir Z
  return new Date(value.replace(' ', 'T') + 'Z');
}

/** "2024-11-01" en la zona horaria de la app — útil para comparar contra un <input type="date"> */
export function toLocalDateKey(value: Date | string | null | undefined): string {
  return parseMySQL(value).toLocaleDateString('en-CA', { timeZone: TZ });
}

// ─── Funciones de formato ─────────────────────────────────────────────────────

/** "01/11/2024" */
export function formatDate(value: Date | string | null | undefined): string {
  const d = parseMySQL(value);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('es-MX', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    timeZone: TZ,
  });
}

/** "1 nov 2024" */
export function formatDateShort(value: Date | string | null | undefined): string {
  const d = parseMySQL(value);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('es-MX', {
    day: 'numeric', month: 'short', year: 'numeric',
    timeZone: TZ,
  }).replace('.', '');
}

/** "viernes, 1 de noviembre de 2024" */
export function formatDateLong(value: Date | string | null | undefined): string {
  const d = parseMySQL(value);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('es-MX', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    timeZone: TZ,
  });
}

/** "14:30" */
export function formatTime(value: Date | string | null | undefined): string {
  const d = parseMySQL(value);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('es-MX', {
    hour: '2-digit', minute: '2-digit',
    timeZone: TZ,
  });
}

/** "01/11/2024 14:30" */
export function formatDateTime(value: Date | string | null | undefined): string {
  const d = parseMySQL(value);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-MX', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
    timeZone: TZ,
  });
}

/** "1 nov 2024, 02:30 p.m." */
export function formatDateTimeShort(value: Date | string | null | undefined): string {
  const fecha = formatDateShort(value);
  return fecha === '—' ? fecha : `${fecha}, ${formatTime(value)}`;
}

/** "1 pza" / "2 pzas" */
export const contar = (n: number | string | null | undefined, uno: string, varios: string) =>
  `${Number(n ?? 0)} ${Number(n ?? 0) === 1 ? uno : varios}`;

// ─── Helpers para filtros SQL (devuelven YYYY-MM-DD en zona local) ─────────────

/** "2024-11-01" — hoy en zona local */
export function todayLocal(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: TZ });
}

/** "2024-11-01" — ayer en zona local */
export function yesterdayLocal(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toLocaleDateString('en-CA', { timeZone: TZ });
}

/** "2024-11-01" — primer día del mes actual en zona local */
export function monthStartLocal(): string {
  const [year, month] = new Date()
    .toLocaleDateString('en-CA', { timeZone: TZ })
    .split('-');
  return `${year}-${month}-01`;
}