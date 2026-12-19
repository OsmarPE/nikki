# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## ⚠️ Read this first

This repo pins **Next.js 16.5.2 / React 19.2.4**, versions newer than your training data. APIs, conventions,
and file structure may differ from what you expect. Before writing Next.js code (routing, data fetching,
caching, server actions, middleware, etc.), check `node_modules/next/dist/docs/` — it's the local docs mirror
for the exact installed version. Heed any deprecation notices you find there.

## Commands

Package manager is **pnpm** (`pnpm-workspace.yaml` present; ignore the stray `package-lock.json`).

```bash
pnpm dev          # start dev server (localhost:3000)
pnpm build        # production build
pnpm start        # run production build
pnpm lint         # eslint (flat config: eslint-config-next core-web-vitals + typescript)
pnpm typecheck    # tsc for the app and for tests/
pnpm test         # all tests (needs a local MySQL/MariaDB in UTC)
pnpm test:unit    # only the tests that need no database
```

Database (MySQL, via `mysql2`). Scripts read `.env.local` first, falling back to `.env`:

```bash
pnpm db:schema    # run migrations only (database/migrations/*.sql, in order)
pnpm db:seed      # run database/seed.sql only (fake data; refused unless the DB is local or named *_test)
pnpm db:setup     # schema + seed (same restriction)
node scripts/create-admin.mjs tu@correo.com   # create an admin user; asks for the password
```

Required env vars (see `.env`): `JWT_SECRET`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`.
Optional, for the asistente: `ANTHROPIC_API_KEY` and `ASISTENTE_LIMITE_DIARIO` (questions per day, default 100, 0 turns it off).

**Tests** (vitest): `tests/unit` covers pure functions; `tests/db` calls the real actions against a database.
The DB tests drop and recreate their own database (`nikki_pruebas_automaticas`), only accept a local server and
never read `.env`. Connection: `TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_USER`, `TEST_DB_PASSWORD` (default
`root@127.0.0.1:3306`, no password). `entrarComo(persona)` sets who is signed in, and `enOtroNavegador` runs two people
at once. Any change to ventas, abonos, caja or inventario needs a test. `.github/workflows/ci.yml` runs types,
tests and build on every push. Lint does not block yet (4 old errors).

## Architecture

This is a single-tenant POS + inventory management system (Spanish domain language throughout: productos,
ventas, inventario, caja, clientes, cuentas por cobrar). Everything is Next.js App Router with Server Actions —
there is no separate REST API layer except for a few file-producing endpoints under `src/app/api/`
(PDF generation, Excel/backup export, image upload).

**Route groups** (`src/app/`):
- `(auth)/login` — public login page.
- `(admin)/*` — the whole authenticated panel (productos, categorias, marcas, colecciones, inventario,
  clientes, ventas, caja, cuentas-por-cobrar, dashboard, configuracion). Wrapped by `(admin)/layout.tsx`,
  which loads the session server-side and redirects to `/login` or `/sin-acceso` as needed.
- `api/pdf/[id]`, `api/export/*`, `api/upload` — route handlers for binary/file responses
  (`@react-pdf/renderer` / `pdf-lib` for PDFs, `exceljs` for spreadsheets).

**Data access — `src/actions/*.ts`**: one file per domain (`productos.ts`, `ventas.ts`, `caja.ts`,
`inventario.ts`, `clientes.ts`, `catalogos.ts`, `usuarios.ts`, `auth.ts`). All are
`'use server'` files that talk to MySQL directly via raw SQL through the shared pool in `src/lib/db.ts` —
there is no ORM. Every mutating action re-checks the session and permission itself (see Auth below) and
calls `revalidatePath` after writing. Follow this same pattern for new actions: get session → check
`tienePermiso` → parameterized query → `revalidatePath`.

**`src/lib/db.ts`**: single `mysql2` pool, stashed on `global` in dev to survive HMR (a fresh pool would be
created per dev-reload otherwise, exhausting `max_connections`). The pool is wrapped in a `Proxy` that
retries once on transient connection errors (`ETIMEDOUT`, `ECONNRESET`, etc.) — the remote Hostinger DB host
has intermittent connection failures. Getting a connection is always retried; a statement only if it is a
`SELECT`/`SHOW`, because a lost INSERT/UPDATE may have been applied. Always import the default export from `@/lib/db`;
don't create new pools/connections elsewhere.

**Auth** (`src/lib/auth.ts` + `src/middleware.ts`): JWT (via `jose`) stored in the `pos_session` cookie,
signed with `JWT_SECRET` (production throws at import time if unset). Payload carries `rol` (`admin` |
`vendedor`) and, for vendedores, a `permisos` map computed once at login (`src/actions/auth.ts` →
`loginAction`). Changes an admin makes to a vendedor's permissions only take effect the next time that user
logs in — permissions are not re-read per-request.
`getSession` does re-check `activo`, `rol` and the password on every request: the token carries `huella`, an HMAC
of the password hash. Deactivating, deleting, changing the role or resetting the password therefore ends that
user's sessions at once. The middleware only checks the signature (it has no DB access) and the layout does not
re-run on client navigation, so every page under `(admin)` must call `exigirSesion()`.

**Reads need guards too**: everything exported from a `'use server'` file can be called from outside, including
through public routes like `/nota/`. Every read action checks permissions (`tienePermiso` / `puedeVerAlguno`).
Server-only helpers without a check, like `getVentaDetalle`, live in `src/lib` (`lib/venta-detalle.ts`), never in
`src/actions`. Use `puedeVerVenta` to decide whether a user may see a venta.

**Login limit** (migration 010, `lib/intentos-login.ts`): 5 attempts per email + IP and 50 per email across all
IPs, every 15 minutes. Attempts are counted before checking the password. If the table is missing or the query
fails, login still works. Resetting a user's password clears their block.

**Permissions model** (`src/lib/permisos.ts`): per-module CRUD flags (`ver`/`crear`/`editar`/`eliminar`) for
a fixed set of modules (`productos`, `categorias`, `marcas`, `colecciones`, `inventario`, `clientes`,
`ventas`, `caja`). Admins bypass all checks (`tienePermiso` always true). `MODULO_RUTA` maps each module to
its admin-panel route and is the single source of truth used by both `middleware.ts` (route-level gating)
and `primerModuloAccesible` (where to redirect a vendedor after login / on unauthorized access). Secondary
routes that belong to a module but aren't its main screen go in `RUTAS_ADICIONALES` (e.g. `/cuentas-por-cobrar`
→ `ventas`); the middleware gates them with that module's `ver` flag. Dashboard and Configuración are
intentionally admin-only and outside the granular permission system (no entry in either map, so
`middleware.ts` never grants a vendedor access regardless of `permisos`). When adding a new permissioned
module/route, update `Modulo`, `MODULOS`, and `MODULO_RUTA` together, and keep the sidebar's `modulo` in
`components/app-sidebar.tsx` consistent with the middleware maps.

**Caja vs. permiso `caja`**: selling and collecting abonos only require `ventas:crear` — the vendedor opens
their own caja session from "Nueva venta" or from the abono modal (`abrirCaja` doesn't check the `caja`
permission). The `caja` permission only gates the `/caja` screen (history and cortes). Each person closes their
own caja; an admin can close anyone's from `/caja`, and `sesiones_caja.cerrada_por` (migration 011) records who
did the corte. Cajas still open are always listed there, whatever their date.

**Precios en `procesarVenta`**: the browser only sends `producto_id` and `cantidad`. Prices, marca (which
decides the promo), `activo` and stock are read from the DB with the rows locked. The client also sends
`totalEsperado`, the total the vendedor saw. If it differs from the server's, nothing is saved and the action
returns `preciosActuales` so the wizard can refresh. Never accept prices or totals from the client as data.
Compare money with `centavos()`, never with raw decimals.

**Respaldo**: `/api/export/backup` dumps every table in the DB plus its triggers, so new tables are
included automatically. There is no "wipe data" or "load sample data" action in the app, on purpose.

**Claves de operación y bloqueo de caja** (migration 009, `lib/clave-operacion.ts`): the browser generates one
`clave` per venta or abono and repeats it on every retry. The server stores it in a unique column and, if it
already exists, returns the saved row instead of inserting again. When the outcome is unknown (lost response, or
`incierto`), keep the same key and let the user retry; only use a new key after a definite success. Anything that
moves money in a caja calls `bloquearCaja` first, inside its transaction (lock order: caja → venta → productos).
`cerrarCaja` locks the same row, so no sale can be left out of a corte.

**Ventas a crédito / abonos** (`database/migrations/006_ventas_abonos.sql`, `src/actions/ventas.ts`): a venta
has `tipo_venta` (`contado` | `credito`); a `credito` sale can be created with no initial payment, so
`ventas.metodo_pago` is nullable — each partial payment lives in its own `abonos` row with its own
`metodo_pago`, `usuario_id`, and `sesion_caja_id`. The outstanding balance is never stored as a column; it's
always computed as `total - SUM(abonos.monto)` (see `getCuentasPorCobrar` / `registrarAbono` in
`ventas.ts`) to avoid desync. Each abono is tied to the caja session open when it was collected, same as a
regular sale. `ventas.ultimo_abono` (migration 007) is the date of the latest abono; it is maintained by
MySQL triggers on `abonos` (insert/update/delete), so app code must never write it — any new way of
creating, editing or deleting abonos keeps it correct automatically.

**Cancelar / cambiar notas** (migration 008, `cancelarVenta` and `procesarVenta({ sustituyeA })` in
`ventas.ts`): currently only for `credito` ventas, gated by `ventas:editar`. A cancelled venta keeps its row
with `estado = 'cancelada'` and its stock is returned as `entrada`/`devolucion` movements, with the folio as
`referencia`. Its abonos are kept: by default the store keeps the anticipo, and the money still counts as
cobrado. The person cancelling can choose to refund part or all of it. A refund is an `abonos` row with
`tipo = 'devolucion'` and a negative `monto`, recorded in that person's open caja. Every money query (corte,
efectivo esperado, dashboard ingresos, export "cobrado") sums `abonos.monto`, so refunds are subtracted
without special cases. Only cancelled notas can have devoluciones.
"Cambiar productos" cancels the old nota, then creates the new one (`sustituye_a` / `sustituida_por` link
them) and moves the old nota's abonos to it with `UPDATE abonos SET venta_id`, all in one transaction. A
fully paid nota can be changed but not cancelled. Any new query that counts *sales* (vendido, número de
ventas, piezas, deuda) must filter `estado = 'activa'`. Queries that count *money collected* (abonos, caja)
must not filter.

**Public nota links** (`src/app/nota/[token]/*`, `lib/nota-publica.ts`, `lib/compartir-nota.ts`): the
"Enviar por WhatsApp" and "Copiar enlace del PDF" buttons in the venta detail page and the wizard's success
screen share `/nota/<token>`, a mobile page with a PDF button, and `/nota/<token>/pdf`. These links need no
login: `/nota/` is in the middleware's `PUBLIC_ROUTES`. The token is `<ventaId>-<HMAC(JWT_SECRET)>`, so it
is not stored in the DB and cannot be guessed by changing the id. Every route under `/nota/` must validate
it with `ventaIdDeToken`. `/uploads` still requires a session, but any logged-in user can load it,
vendedores included: the middleware lets `/uploads/` through before the module checks, because it is not a
module route. The public page loads product photos through `/nota/<token>/foto/<productoId>`, which only
serves photos of products in that nota. The PDF is
built by `lib/pdf-nota.ts`, which both `/api/pdf/[id]` (with session) and the public route use.

**Listas de Ventas, Abonos e Inventario**: filtered and paginated in SQL over all rows, with the filters in the URL
(`lib/ventas-filtros.ts`, `hooks/use-filtros-url.ts`). The queries live in `lib/ventas-consultas.ts` and
`lib/inventario-consultas.ts` and check permissions themselves. Use `paginar` and `contiene` (escapes `%` and `_`) for new
lists; don't load "the last 500" and filter in the browser. The `ESTADO_PAGO` SQL must match `estadoPago()`. With a day
selected, the list shows everything collected that day, without a limit, because its total must be exact.

**Ingresos del día** (Caja, Dashboard and Ventas › Hoy): counted by the date the money was collected, never by the date
the caja was opened.

**Asistente** (`/asistente`, migration 012, `api/asistente/route.ts`): AI chat, admin-only and read-only. The model never
writes and never sends SQL: it picks one of the queries in `lib/asistente-consultas.ts` and its parameters. Build every query with
`consulta()`, which checks the admin role. What a query returns leaves for an external provider, so never include phones, emails or
free-text notes. Compute totals in the query, not in the model, and reuse the functions behind the screens so the numbers match.
`lib/asistente-ia.ts` is the only file that knows the provider and model. The daily limit (`lib/asistente-uso.ts`) is
store-wide, and if it cannot be counted no question is sent. The answer is streamed as one JSON event per line (`EventoAsistente`). Conversations are not stored. Tests replace `fetch` and
never call the real API.

**Dates**: MySQL stores UTC and the store works in Mexico time. Show dates only with the helpers in `lib/utils.ts`
(`formatDate`, `formatTime`, `todayLocal`…), never with a bare `toLocaleDateString()` or `toISOString().slice()`.
Screens use `formatDateShort` ("17 dic 2026") or `formatDateTimeShort`; `formatDate` is for the PDF.
In SQL, compare days with `DATE(columna - INTERVAL 6 HOUR) = ?` and `todayLocal()`, never with `CURDATE()`.

**Inventory rules**: manual `salida` movements are admin-only. They must use motivo `ajuste` and need a
written reason in `notas`. Deleting a movement is admin-only too, and the ones created by a sale or by
cancelling a nota cannot be deleted. This is enforced in `actions/inventario.ts`, not just hidden in the UI.
Vendedores only register entradas. `productos.stock` is never editable through `actualizarProducto`; it
only changes through movements. Image uploads (`/api/upload`) need `productos:crear` or
`productos:editar`.

**Soft deletes are inconsistent by design, not by accident** — check the actual column before writing
queries:
- `productos`: `activo` (TINYINT) flag.
- `colecciones`: `deleted_at` timestamp.
- `categorias`, `marcas`, and other simple catalog tables: hard rows, no soft delete.

**Database schema**: `database/migrations/NNN_*.sql`, applied in filename order by `scripts/db-seed.mjs`.
When changing the schema, add a new numbered migration rather than editing an existing one, and update
`src/types/index.ts` (the hand-written row types used across actions/components) to match.

## UI conventions

- shadcn/ui, but configured with `"style": "base-nova"` on top of **`@base-ui/react`** (not Radix) —
  `components.json` sets this explicitly. When adding shadcn components, this affects which primitives get
  generated.
- Path aliases (`tsconfig.json` / `components.json`): `@/components`, `@/components/ui`, `@/lib`, `@/hooks`,
  bare `@/*` → `src/*`.
- Generated primitives live in `src/components/ui`; app-specific composites in `src/components/ui-custom`.
- Tailwind v4 (CSS-based config, no `tailwind.config.*`); theme lives in `src/app/globals.css`.
- Forms: `react-hook-form` + `zod` via `@hookform/resolvers`; validation schemas in `src/lib/validations.ts`.
- Tables: `@tanstack/react-table`.
- Product photos: `ProductoThumb` / `FotoProducto`, which show an icon when the file is missing. Don't use a bare `<img>`.
- Theme variables are `oklch(...)`: use `var(--border)`, never `hsl(var(--border))` (invalid, the color disappears).
