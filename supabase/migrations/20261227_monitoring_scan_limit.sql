-- 20261227_monitoring_scan_limit.sql
-- Scan monitoring: batas target per LOT dijaga database.
--   Sebelumnya batas hanya dihitung di layar HP, jadi dua HP yang scan bersamaan bisa melebihi target order.
--   Fungsi ini mengunci baris LOT order, menghitung CT yang sudah ter-scan, lalu menyimpan atau menolak (satu transaksi).
--   CT = net box / berat standar di SKU Master (LOT belum terdaftar = 200 kg), pembulatan sama dengan tampilan scanner.
-- Boleh dijalankan sebelum atau sesudah deploy: selama fungsi ini belum ada, server memakai pengecekan biasa (tanpa kunci).
-- Data lama tidak diubah. Aman dijalankan ulang.

begin;

-- p_scan: kolom vcp-op-scan_logs untuk 1 box (po_number, arrival_time, serial_number, lot_code, net_weight_kg, ...).
-- Hasil: { result: 'saved' | 'duplicate' | 'over' | 'no_order' | 'no_lot', lot_net_kg, scanned_ct, target_ct }
create or replace function public.save_monitoring_scan(p_scan jsonb, p_tolerance_ct numeric)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_po text := p_scan->>'po_number';
  v_rit text := p_scan->>'arrival_time';
  v_lot text := p_scan->>'lot_code';
  v_sn text := p_scan->>'serial_number';
  v_net numeric := (p_scan->>'net_weight_kg')::numeric;
  v_target numeric;
  v_std numeric;
  v_sum numeric;
begin
  -- Header dikunci lebih dulu (urutan sama dengan import_orders): import yang sedang mengganti item PO ini ditunggu sampai selesai
  perform 1 from public."vcp-op-orders" o where o.po_number = v_po and o.arrival_time = v_rit for share;
  if not found then return jsonb_build_object('result', 'no_order'); end if;

  -- Scan lain untuk LOT yang sama menunggu di sini
  select i.qty_usage_ct into v_target from public."vcp-op-order_items" i
  where i.po_number = v_po and i.arrival_time = v_rit and i.lot_code = v_lot
  order by i.id limit 1 for update;
  if not found then return jsonb_build_object('result', 'no_lot'); end if;

  -- Duplikat dicek sebelum target: kiriman ulang box terakhir tidak boleh dijawab "melebihi target"
  if exists (select 1 from public."vcp-op-scan_logs" s where s.po_number = v_po and s.arrival_time = v_rit and s.serial_number = v_sn) then
    return jsonb_build_object('result', 'duplicate');
  end if;

  select coalesce(sum(s.net_weight_kg), 0) into v_sum from public."vcp-op-scan_logs" s
  where s.po_number = v_po and s.arrival_time = v_rit and s.lot_code = v_lot;
  select nullif(m.std_net_weight_kg, 0) into v_std from public."vcp-op-sku_master" m where m.lot_code = v_lot;
  v_std := coalesce(v_std, 200);

  if round(v_sum / v_std, 2) + v_net / v_std > coalesce(v_target, 0) + p_tolerance_ct then
    return jsonb_build_object('result', 'over', 'lot_net_kg', v_sum, 'scanned_ct', round(v_sum / v_std, 2), 'target_ct', coalesce(v_target, 0));
  end if;

  insert into public."vcp-op-scan_logs" (
    po_number, arrival_time, serial_number, lot_code, pmi_run_no, case_number, gross_weight_kg, net_weight_kg, moisture, grade_code,
    is_bypassed, scanned_by, fumigation_date, aging_days, fum_status, location_id, zone_id, zone_group
  ) values (
    v_po, v_rit, v_sn, v_lot, p_scan->>'pmi_run_no', p_scan->>'case_number', (p_scan->>'gross_weight_kg')::numeric, v_net,
    (p_scan->>'moisture')::numeric, p_scan->>'grade_code', coalesce((p_scan->>'is_bypassed')::boolean, false), p_scan->>'scanned_by',
    (p_scan->>'fumigation_date')::date, (p_scan->>'aging_days')::integer, p_scan->>'fum_status',
    p_scan->>'location_id', p_scan->>'zone_id', p_scan->>'zone_group'
  )
  on conflict (po_number, arrival_time, serial_number) do nothing;
  if not found then return jsonb_build_object('result', 'duplicate'); end if;

  return jsonb_build_object('result', 'saved', 'lot_net_kg', v_sum + v_net, 'scanned_ct', round((v_sum + v_net) / v_std, 2), 'target_ct', coalesce(v_target, 0));
end;
$$;

revoke all on function public.save_monitoring_scan(jsonb, numeric) from public, anon, authenticated;
grant execute on function public.save_monitoring_scan(jsonb, numeric) to service_role;

commit;

-- Rollback (kode tetap jalan, kembali ke pengecekan biasa):
--   drop function if exists public.save_monitoring_scan(jsonb, numeric);
