-- Link report evidence publik (dibagikan ke WhatsApp).
-- scope 'order'    = 1 PO + RIT (vcp-op-orders: po_number + arrival_time)
-- scope 'dispatch' = 1 armada  (vcp-op-outbound_dispatch_sessions.id)
-- Token acak 32 byte (base64url), tidak berurutan. Tidak ada masa berlaku: link aktif sampai di-revoke Admin.
-- Hanya diakses server (service role); anon/authenticated tidak punya akses sama sekali.

create table if not exists "vcp-op-report_share_links" (
  id uuid primary key default gen_random_uuid(),
  token text not null unique,
  scope text not null check (scope in ('order', 'dispatch')),
  po_number text,
  arrival_time text,
  dispatch_id bigint,
  created_by uuid references app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references app_users(id) on delete set null,
  last_viewed_at timestamptz,
  view_count integer not null default 0,
  constraint report_share_links_scope_key check (
    (scope = 'order' and po_number is not null and arrival_time is not null and dispatch_id is null)
    or (scope = 'dispatch' and dispatch_id is not null and po_number is null and arrival_time is null)
  )
);

-- Satu link aktif per PO+RIT dan per armada ("pakai link yang sudah ada")
create unique index if not exists report_share_links_active_order
  on "vcp-op-report_share_links" (po_number, arrival_time)
  where scope = 'order' and revoked_at is null;

create unique index if not exists report_share_links_active_dispatch
  on "vcp-op-report_share_links" (dispatch_id)
  where scope = 'dispatch' and revoked_at is null;

create index if not exists report_share_links_created_at
  on "vcp-op-report_share_links" (created_at desc);

alter table "vcp-op-report_share_links" enable row level security;
revoke all on "vcp-op-report_share_links" from anon, authenticated;
