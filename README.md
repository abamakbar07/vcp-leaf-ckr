<p align="center">
  <img src="public/assa-logo.jpg" alt="ASSA Logistics" height="80">
</p>

# VCP Leaf CKR — Warehouse Operations App

Built for **ASSA Logistics**.

A web app for running day-to-day warehouse work for leaf and clove material. It covers outbound picking and loading, inbound ASN and receiving, inventory control, delivery notes (*surat jalan*), management dashboards, and a Hioki data-logger tool.

Built with **Next.js 16 (App Router, Turbopack)**, **React 19**, **Tailwind CSS 4** and **Supabase** (Postgres + Storage).

> ⚠️ This project runs a recent Next.js version whose APIs and conventions differ from older releases. Before changing framework-level code, read the bundled docs in `node_modules/next/dist/docs/` (see [AGENTS.md](AGENTS.md)).

---

## Features

| Module | Route | Who can use it | What it does |
| --- | --- | --- | --- |
| Scanner & Picking | `/scanner` | Administrator, Admin, Checker, FD | Barcode picking against orders, bypass/manual picks, staging monitoring with photo evidence, dispatch sessions, picking/scan logs |
| Inbound | `/inbound` | Administrator, Admin, Checker, FD | Inbound documents by container + DN + trip (manual entry by ops, bulk Excel upload by Admin), SN recording by scan, WMS receiving |
| Inventory | `/inventory` | Administrator, Admin, Checker, FD | Inventory balances, snapshots, IB search by SKU/material type, printable stock cards |
| Loading Dock | `/dock` | Administrator, Admin, Checker, FD, Security (Planning & Rekap: Administrator, Admin) | Timeslot loading dock: truck arrivals per chamber/dock, gate and loading/unloading photo evidence, planning import and matching, daily recap (WhatsApp text, photo ZIP, Excel) |
| Driver registration | `/dock/register` | **Public** (QR at the security post) | Drivers register their arrival (vendor, loading/unloading, type, plate, name, phone) and get a queue number |
| Surat Jalan | `/tools/surat-jalan` | Administrator, Admin, Checker, FD | Generates delivery notes, printed as A4 portrait |
| Dashboard | `/dashboard` | All roles | KPIs plus PO, Lot and RIT tracking tables; daily Excel export and date-range shipment recap (Excel, with clickable evidence links) |
| Evidence report | `/r/<token>` | **Public** (anyone with the link) | Read-only evidence page per PO+RIT, per truck, or per loading-dock arrival, shared to WhatsApp via **Generate Report** |
| Admin Panel | `/admin` | Administrator, Admin | User and PIN management, SKU master, order and inventory imports, exports |
| Profile | `/profile` | All signed-in users | Change your own PIN |
| Order Email | `/tools/order-email` | Administrator, Admin | Reads customer order emails (`.msg`), keeps the latest version per ship date, flags revisions, and downloads an Excel in the **Import Order** format for Admin Panel |
| Hioki Tools | `/tools/hioki` | All signed-in users | Upload and collect temperature/humidity logger files |

The landing page (`/`) links to each module.

**Navigation.** Every page shares one navigation bar, rendered once by the root layout ([components/AppShell.tsx](components/AppShell.tsx), [components/AppNav.tsx](components/AppNav.tsx)). Menu items and the role each one needs live in [lib/navigation.ts](lib/navigation.ts); access rules still come from [lib/auth/rbac.ts](lib/auth/rbac.ts). On wide screens (≥1024px) the bar sticks to the top and has a **Tools** menu and a user menu (Profile & PIN, theme, Logout). Below that it is a ☰ button that opens a drawer. `/scanner` gets a slim RF bar with only a menu button, so the scan screen stays clean. The public pages `/r/<token>` and `/dock/register` have no app navigation.

**Dark mode.** Users choose System, Light or Dark from the user menu or drawer; the choice is saved per device. System follows the phone/PC setting. Colors are remapped in [app/dark-theme.css](app/dark-theme.css), and printouts (Surat Jalan, stock cards) stay white.

The older `/loading` page still works but is no longer linked; loading is done in the **3. LOADING** tab of `/scanner`.

---

## Order Email (admin tool)

`/tools/order-email` (menu **Tools → Order Email**, Administrator and Admin only) replaces saving each order email's attachments into dated folders by hand.

1. Save the customer's order emails (`.msg`, dragged out of Outlook) into one folder, then click **Scan folder inbox** (pick the folder once; later scans skip files already read). **+ Pilih file .msg** and drag & drop also work.
2. The tool reads the Leaf Excel attachments (sheets whose cell A1 is `HMS` or `PMID`; Clove & CSF sheets are ignored for now) and the DN PDF file names. Each email's Excel is a cumulative snapshot, so versions are merged **per ship date and category**; the newest email wins.
3. Each new version is compared with the previous one: lines added or removed, qty / ETA / blend changes, DN replaced, and DN / netto filled in later. Anything not yet marked **Tandai sudah dicek** stays in the **Perlu dicek** list, so a revision email cannot be skipped silently.
4. **⬇ Download Excel** (per category, per date, or everything shown) writes `Order_Import_*.xlsx`:
   - sheet **Import Order**: exactly the columns of the Admin Panel import template (`wh_id, po_number, lot_code, qty_usage_ct, arrival_date, arrival_time, blend_code`). `arrival_date` is the ship date and `arrival_time` the ETA. `wh_id` comes from the **WH ID untuk Import** field (default `WH01`)
   - sheet **Detail**: the same rows plus DN, netto, material, gudang and the source email time, for checking before upload
   - sheet **Peringatan** (only when needed): missing ETA / lot, the same PO + ETA on two ship dates (the database key is PO + RIT, so one would overwrite the other), and versions not yet checked

A cell holding several PO numbers (`101438141, 101438142, 101438143`) is exported as-is: `po_number` and qty stay exactly as in the email.

Everything is read in the browser and kept in that browser's IndexedDB (parsed rows only, not the `.msg` files or PDFs). Nothing is sent to Supabase; the Excel is uploaded through the normal Admin Panel import. Code: [lib/tools/orderEmail.ts](lib/tools/orderEmail.ts), [components/tools/orderEmail/](components/tools/orderEmail/).

---

## Getting started

### Prerequisites

- Node.js 20+
- npm (a `package-lock.json` is committed; a `pnpm-lock.yaml` is also present if you prefer pnpm)
- A Supabase project

### 1. Install

```bash
npm install
```

### 2. Configure environment

Create `.env.local` in the project root:

```bash
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service role key>   # server-only: never expose to the browser
APP_BASE_URL=https://<your-domain>              # optional: base URL for public report links (default: request origin)
```

`SUPABASE_SERVICE_ROLE_KEY` is used only by server code ([lib/supabaseAdmin.ts](lib/supabaseAdmin.ts)) and the scripts. Do not commit `.env.local`. The app does **not** use the Supabase anon key: see [Security model](#security-model).

### 3. Set up the database

Run the SQL files in [supabase/migrations/](supabase/migrations/) in order, using the Supabase SQL editor or `supabase db push`:

1. `20261123_auth_rbac.sql`: users, sessions, audit logs, security settings, RLS
2. `20261201_sku_material_type.sql`: adds `material_type` to the SKU master
3. `20261202_report_share_links.sql`: tokens for public evidence report links (`vcp-op-report_share_links`)
4. `20261203_dock_timeslot.sql`: Timeslot Loading Dock tables (`vcp-op-dock_plans`, `vcp-op-dock_arrivals`, `vcp-op-dock_photos`), the `Security` role, and the `dock` scope for report links
5. `20261204_inbound_container_dn.sql`: inbound documents keyed by container + DN (`container_no`, `dn_no`, `trip_no`, `input_source`, `notes` on `inbound_asn`) and the RPCs `inbound_save_docs` / `inbound_update_doc` used by `/api/inbound/docs`. Requires the existing inbound tables

> **Note:** These migrations do **not** cover the whole schema. The operational tables (`vcp-op-orders`, `vcp-op-order_items`, `vcp-op-sku_master`, `vcp-op-scan_logs`, `vcp-op-picking_logs`, `vcp-op-picking_manual`, `vcp-op-po_status`, `vcp-op-outbound_dispatch_sessions`, `vcp-op-staging_monitoring_logs`), the inbound and inventory tables (`inbound_asn`, `inbound_asn_items`, `inbound_asn_summary`, `inbound_scan_logs`, `inventory_balance`, `inventory_balance_current`, `inventory_snapshots`, `app_settings`, `hioki_uploads`) and the RPC `finalize_inventory_snapshot` must already exist in your Supabase project.
>
> PINs are stored only as argon2id hashes in `app_users.pin_hash`.

**Security hardening migrations** (run each one *after* the code that needs it is deployed):

1. `20261211_pin_hash.sql`, then `npx tsx scripts/hash-pins.ts` to hash the existing PINs, then deploy, then `20261212_drop_plain_pin.sql`. Deploying before the backfill locks everyone out
2. `20261213_hioki_lockdown.sql`: `hioki_uploads` and the `hioki-uploads` bucket are server-only (bucket private)
3. `20261214_admin_lockdown.sql`: SKU master, inventory snapshots, `app_settings`, `finalize_inventory_snapshot`
4. `20261215_evidence_upload_lockdown.sql`: no anonymous uploads to `staging-evidence`
5. `20261216_final_lockdown.sql`: revokes every anon/authenticated grant in `public` (tables, views, sequences, functions), drops their policies and storage policies, and changes default privileges so new objects are not exposed. It ends with check queries

Create these **Storage buckets**:

- `staging-evidence`: photos from staging monitoring, dispatch and the loading dock. Must be **public**: the public evidence report and Excel links show these photo URLs directly. Uploads go only through signed upload URLs issued by `/api/uploads/evidence`
- `hioki-uploads`: Hioki logger files. **Private**: downloads use short-lived signed URLs from the server

### 4. Seed initial users (optional)

```bash
npx tsx scripts/seed-users.ts
```

The script creates the predefined accounts in [scripts/seed-users.ts](scripts/seed-users.ts) and skips any that already exist. It prints a table of **initial PINs**. Hand these out securely: users are forced to change their PIN on first login.

### 5. Run

```bash
npm run dev      # http://localhost:3000
```

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the dev server (Turbopack) |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | Run ESLint |

---

## Authentication & roles

- Users sign in with a **User ID + 6-digit PIN**. Weak PINs (repeated, sequential or patterned digits) are rejected.
- Sessions are server-side. The `vcp_session` cookie holds a random token, and only its SHA-256 hash is stored in `user_sessions`. Sessions last 12 hours by default.
- After 5 failed logins an account is locked for 15 minutes. These limits are constants in [app/api/auth/login/route.ts](app/api/auth/login/route.ts). The `app_security_settings` table is seeded with matching values, but the code does not read it yet.
- Login, PIN and user-management events are written to `auth_audit_logs`.
- [middleware.ts](middleware.ts) redirects unauthenticated requests to `/login` (APIs get `401`). Per-role access is enforced in [lib/auth/rbac.ts](lib/auth/rbac.ts) and [components/auth/RoleGuard.tsx](components/auth/RoleGuard.tsx).

| Level | Role | Default home | Access |
| --- | --- | --- | --- |
| 1 | Administrator | `/admin` | Everything |
| 2 | Admin | `/dashboard` | Everything. Cannot manage Administrator/Admin accounts or grant those roles |
| 3 | Management | `/dashboard` | Dashboard only |
| 4 | Checker | `/scanner` | Operational tools + dashboard |
| 5 | FD | `/scanner` | Operational tools + dashboard |
| 6 | Security | `/dock` | Loading Dock only (arrivals, gate/process photos, status, WhatsApp report) |

Accounts flagged as **Super User** can only be modified by another Super User.

## Public evidence reports (WhatsApp sharing)

The app is the single source of truth: the team updates monitoring/loading (with photos) in the app, and WhatsApp only carries a link.

- **Generate Report** (scanner Monitoring tab, scanner Loading tab, dashboard PO row and RIT table) creates a link, or reuses the active one, and copies a ready-to-send WhatsApp message. **Share ke WhatsApp** opens `wa.me` with the same text. Any signed-in role can generate.
- Two levels: per **PO + RIT** (one `vcp-op-orders` row) and per **truck** (one dispatch session, all its POs).
- The button is enabled only when there is at least 1 evidence photo (`MIN_EVIDENCE_PHOTOS`).
- Links use a random 256-bit token (`/r/<token>`), never expire, and are read live from the database, so photos added later appear without regenerating. Admins revoke links in **Admin → Link Report Evidence Publik**.
- The public page shows no internal user names, serial numbers, fumigation data or notes. It is `noindex` and has Open Graph tags for the WhatsApp preview.
- The message templates and related settings live in one file: [config/reportShare.ts](config/reportShare.ts).

## Timeslot Loading Dock

One record per truck arrival replaces manual WhatsApp updates and photo collecting.

1. **Driver** opens `/dock/register` (public; print the link as a QR at the security post) and submits vendor, loading/unloading, type (Leaf/Clove or Sundries), plate, name and phone. They get a queue number (e.g. `D1203-007`). Re-submitting the same plate on the same day returns the same number. The endpoint is rate-limited per IP and has a honeypot field.
2. **Security** (`/dock` → Kedatangan) opens the arrival, sees where to send the driver (chamber + dock from the linked plan), fills container/seal/DN/trip, and takes the gate photos: Surat Jalan, SIM, KIR, front and side of the vehicle, wheel chock, ignition key removed, and container/seal numbers (required only when a container number is set). **Gate OK** is blocked until the required photos exist. Status then goes Di Dock → Proses → Selesai → Keluar.
3. **Security or Checker** add loading/unloading photos: container before, 1/4, 1/2, full, container after, other.
4. **Admin** (`/dock` → Planning) imports the plan from Excel (template button) or adds rows manually: date, slot time, vendor, activity, type, container no., DN no., trip, chamber (SFP, PMID-2027, PMID-A, PMID-B, HMS, CLOVE) and dock no. (free text).
5. **Generate Report** in the arrival detail creates the public `/r/<token>` page (driver phone masked) and copies the WhatsApp message. **Rekap** copies a daily WhatsApp/email recap with every report link, downloads all photos as a ZIP (one folder per arrival), and exports Excel.

**Plan vs actual on different days (H-1 / H+1).** The plan date and the actual arrival date are stored separately and never overwrite each other. Arrivals are matched to plans within ±`DOCK_MATCH_WINDOW_DAYS` (2) days, scored by container no., DN, vendor and activity, with a penalty per day apart. An exact, unambiguous container/DN match links automatically; otherwise Security/Admin pick from suggestions or search plans with no date limit. Badges show *Sesuai plan*, *Terlambat H+n* or *Lebih awal H-n*. A plan with no arrival after the window becomes *Tidak datang*. Arrivals that are still open stay on the security list after midnight.

Labels, chambers, photo categories, required photos and the matching window live in [config/dockTimeslot.ts](config/dockTimeslot.ts). The WhatsApp templates (`WA_TEMPLATE_DOCK`, `WA_TEMPLATE_DOCK_DAILY`) are in [config/reportShare.ts](config/reportShare.ts). Photos go to `staging-evidence/dock/<arrivalId>/`.

---

## Project structure

```
app/                 Routes (App Router)
  api/auth/          Login, logout, session/PIN change
  api/admin/users/   User management API
  api/reports/       Share links (generate/revoke) and shipment recap Excel export (streamed)
  r/[token]/         Public evidence report page
  dock/              Timeslot Loading Dock (dock/register = public driver form); API in api/dock/
  admin/ dashboard/ inbound/ inventory/ loading/ scanner/ profile/ login/
  tools/hioki/       Hioki logger tool
  tools/surat-jalan/ Delivery note generator
components/          UI, grouped by module (admin, dashboard, dock, inbound, inventory, reports, scanner, tools, ui)
config/              reportShare.ts: WhatsApp templates and report settings; dockTimeslot.ts: loading dock rules
lib/                 Data access and domain logic
  auth/              PIN/session crypto, RBAC, session helpers
  apiClient.ts       Browser fetch helper for /api/* (session cookie)
  supabaseAdmin.ts   Server client (service role, server-only)
  *Data.ts, *Server.ts  Server-only data access used by the API routes
  excel.ts, dashboardExport.ts   Import/export (xlsx)
  reports/           Server-side evidence report data, share links, WhatsApp message
  dock/              Loading dock data access, validation, plan matching
scripts/             One-off scripts (user seeding)
supabase/migrations/ SQL migrations
types/               Ambient type declarations
```

---

## Security model

- **The browser never talks to the Supabase database.** Every read and write goes through a route under `app/api/`, which checks the session and the role's module with `requireApiAuth()` ([lib/auth/session.ts](lib/auth/session.ts)) and then uses the service-role client. The anon key is not used anywhere, and `20261216_final_lockdown.sql` removes every anon/authenticated grant.
- **Photos** are uploaded straight to storage with a signed upload URL whose path the server chooses. The URLs saved with a record are checked against the expected folder.
- **Pages** are protected twice: [proxy.ts](proxy.ts) sends requests without a session cookie to `/login`, and each page's server `RoleGuard` checks the role.
- **Audit identity** (scanned by, loaded by, uploaded by, and so on) comes from the session, never from the request body.
- `server-only` modules cannot be bundled into client code, and ESLint (`no-restricted-imports`) blocks creating a Supabase client outside [lib/supabaseAdmin.ts](lib/supabaseAdmin.ts) and `scripts/`.

---

## Deployment

The app is a standard Next.js app and runs on Vercel or any Node host:

```bash
npm run build && npm run start
```

Set the same environment variables on the host (including `APP_BASE_URL` for the production domain). Serve over HTTPS so that the session cookie and the camera photo capture (staging and dispatch evidence) work.

---

## License

[MIT](LICENSE) © 2026 Muhamad Akbar Afriansyah
