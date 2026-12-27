'use client';
// Inbound: dokumen bongkaran per Container + DN + Rit (input manual ops / upload Excel admin) -> scan SN -> receive WMS
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { PageContainer } from '@/components/ui/Page';
import ScanBacklog, { useFailedScans, useUnsentWarning, type FailedScan } from '@/components/scan/ScanBacklog';
import { SegmentedTabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { canAccessModule, type AuthenticatedUser } from '@/lib/auth/rbac';
import { loadSkuMaps } from '@/lib/sku';
import { docLabel, r2, type AsnItem, type AsnSummary, type DocStatus } from '@/lib/inbound';
import DocList from '@/components/inbound/DocList';
import DocForm from '@/components/inbound/DocForm';
import DocUpload from '@/components/inbound/DocUpload';
import DocHeader from '@/components/inbound/DocHeader';
import RecordTab, { type InboundScanCtx } from '@/components/inbound/RecordTab';
import ReceiveTab from '@/components/inbound/ReceiveTab';
import { BTN_GHOST, inboundApi } from '@/components/inbound/shared';

type View = 'scan' | 'receive' | 'sku';
const VIEWS: [View, string][] = [['scan', '📷 Scan SN'], ['receive', '✅ Receive WMS'], ['sku', '📄 SKU']];
type StatusFilter = DocStatus | 'ALL';
type Detail = { doc: AsnSummary; items: AsnItem[] };

export default function InboundPage() {
  return (
    <Suspense fallback={<PageContainer width="narrow"><p className="text-gray-500">Memuat...</p></PageContainer>}>
      <InboundApp />
    </Suspense>
  );
}

function InboundApp() {
  const router = useRouter();
  const sp = useSearchParams();
  const docId = Number(sp.get('doc')) || null;
  const viewParam = sp.get('view');
  const view: View = viewParam === 'receive' || viewParam === 'sku' ? viewParam : 'scan';

  const { notify, toast } = useToast();
  const [user, setUser] = useState<AuthenticatedUser | null | undefined>(undefined);
  const [skuMap, setSkuMap] = useState<Map<string, number>>(new Map());
  const [typeMap, setTypeMap] = useState<Map<string, string>>(new Map());

  // Daftar
  const [docs, setDocs] = useState<AsnSummary[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<StatusFilter>('OPEN');

  // Workspace
  const [detail, setDetail] = useState<Detail | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(false);

  // Modal
  const [form, setForm] = useState<{ initial: Detail | null; addSkus?: string[] } | null>(null);
  const [showUpload, setShowUpload] = useState(false);

  // Scan yang masih dikirim / gagal tersimpan (semua dokumen di perangkat ini), tetap tampil di tab dan halaman mana pun
  const [waiting, setWaiting] = useState(0);
  const onWaiting = useCallback((d: 1 | -1) => setWaiting(n => n + d), []);
  const { failed, add: addFailed, remove: removeFailed } = useFailedScans<InboundScanCtx>('inbound_failed_scans_v1');
  const [retry, setRetry] = useState<FailedScan<InboundScanCtx> | null>(null);
  const onRetryTaken = useCallback(() => setRetry(null), []);
  useUnsentWarning(waiting);
  // Scan normal selesai dalam sekejap: jumlah antrean baru ditampilkan kalau lambat, supaya layar tidak melompat
  const [slow, setSlow] = useState(false);
  const sending = waiting > 0;
  useEffect(() => {
    if (!sending) return;
    const t = setTimeout(() => setSlow(true), 1000);
    return () => { clearTimeout(t); setSlow(false); };
  }, [sending]);

  useEffect(() => {
    fetch('/api/auth/session', { cache: 'no-store' })
      .then(r => r.json()).then(d => setUser(d.user ?? null)).catch(() => setUser(null));
    loadSkuMaps().then(m => { setSkuMap(m.weights); setTypeMap(m.types); }).catch(() => {});
  }, []);

  const isAdmin = !!user && canAccessModule(user.role, 'admin');
  const checker = user?.full_name || '';

  const loadList = useCallback(async (query: string, st: StatusFilter) => {
    setListLoading(true);
    try {
      const res = await inboundApi<{ docs: AsnSummary[] }>(`/api/inbound/docs?status=${st}&q=${encodeURIComponent(query.trim())}`);
      setDocs(res.docs);
    } catch (e) { notify(`❌ Gagal memuat dokumen: ${(e as Error).message}`, 'error'); }
    finally { setListLoading(false); }
  }, [notify]);

  // Cari dengan jeda supaya tidak request setiap ketikan
  useEffect(() => {
    const t = setTimeout(() => loadList(q, status), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [q, status, loadList]);

  const loadDetail = useCallback(async (id: number) => {
    try {
      setDetail(await inboundApi<Detail>(`/api/inbound/docs/${id}`));
    } catch (e) {
      notify(`❌ ${(e as Error).message}`, 'error');
      router.replace('/inbound');
    }
  }, [notify, router]);

  useEffect(() => {
    if (!docId) return;
    let cancelled = false;
    inboundApi<Detail>(`/api/inbound/docs/${docId}`)
      .then(d => { if (!cancelled) setDetail(d); })
      .catch(e => { if (cancelled) return; notify(`❌ ${(e as Error).message}`, 'error'); router.replace('/inbound'); });
    return () => { cancelled = true; };
  }, [docId, notify, router]);

  const whOptions = useMemo(() => Array.from(new Set(docs.map(d => d.wh_id))).sort(), [docs]);

  const openDoc = (id: number, v: View = 'scan') => { setDetail(d => (d?.doc.asn_id === id ? d : null)); router.push(`/inbound?doc=${id}&view=${v}`); };
  const backToList = () => { router.push('/inbound'); loadList(q, status); };
  const setView = (v: View) => { if (docId) router.replace(`/inbound?doc=${docId}&view=${v}`, { scroll: false }); };

  const retryFailed = (f: FailedScan<InboundScanCtx>) => {
    setRetry(f);
    if (docId !== f.ctx.asnId || view !== 'scan') openDoc(f.ctx.asnId, 'scan');
  };

  const onSaved = (id: number) => {
    const wasEdit = !!form?.initial;
    setForm(null);
    loadList(q, status);
    if (wasEdit && docId === id) { loadDetail(id); setReloadKey(k => k + 1); }
    else openDoc(id, 'scan');
  };

  const toggleStatus = async () => {
    if (!detail) return;
    const next: DocStatus = detail.doc.status === 'OPEN' ? 'CLOSED' : 'OPEN';
    if (next === 'CLOSED' && !confirm(`Tutup dokumen ${docLabel(detail.doc)}? Scan SN akan dikunci.`)) return;
    setBusy(true);
    try {
      setDetail(await inboundApi<Detail>(`/api/inbound/docs/${detail.doc.asn_id}`, { method: 'PATCH', json: { status: next } }));
      notify(next === 'CLOSED' ? '🔒 Dokumen ditutup.' : '🔓 Dokumen dibuka lagi.', 'success');
    } catch (e) { notify(`❌ ${(e as Error).message}`, 'error'); }
    finally { setBusy(false); }
  };

  const removeDoc = async () => {
    if (!detail) return;
    const d = detail.doc;
    if (!confirm(`Hapus dokumen ${docLabel(d)} (${d.wh_id}) beserta ${d.scanned_boxes} scan SN di dalamnya? Tidak bisa dibatalkan.`)) return;
    setBusy(true);
    try {
      await inboundApi(`/api/inbound/docs/${d.asn_id}`, { method: 'DELETE' });
      notify('🗑️ Dokumen dihapus.', 'success');
      setDetail(null);
      backToList();
    } catch (e) { notify(`❌ ${(e as Error).message}`, 'error'); }
    finally { setBusy(false); }
  };

  const doc = detail && detail.doc.asn_id === docId ? detail.doc : null;

  return (
    <PageContainer width="narrow">
      {toast}

      <div>
        <ScanBacklog waiting={slow ? waiting : 0} failed={failed} onRetry={retryFailed} onRemove={removeFailed} describe={c => c.label} />
        {!docId ? (
          <DocList docs={docs} loading={listLoading} q={q} status={status} isAdmin={isAdmin}
            onQ={setQ} onStatus={setStatus} onOpen={id => openDoc(id)} onRefresh={() => loadList(q, status)}
            onNew={() => setForm({ initial: null })} onUpload={() => setShowUpload(true)} />
        ) : !doc ? (
          <div className="bg-white rounded-lg border border-gray-200 p-6 text-center text-gray-500">Memuat dokumen...</div>
        ) : (
          <>
            <DocHeader doc={doc} isAdmin={isAdmin} busy={busy} onBack={backToList}
              onEdit={() => setForm({ initial: detail })} onToggleStatus={toggleStatus} onDelete={removeDoc} />

            <SegmentedTabs className="mb-3" ariaLabel="Tampilan dokumen"
              items={VIEWS.map(([v, l]) => ({ key: v, label: v === 'sku' ? `${l} (${detail!.items.length})` : l }))}
              value={view} onChange={setView} />

            {view === 'scan' && (
              <RecordTab asn={doc} reloadKey={reloadKey} skuMap={skuMap} typeMap={typeMap} notify={notify}
                onAddSkus={skus => setForm({ initial: detail, addSkus: skus })} onReopen={toggleStatus}
                paused={!!form || showUpload} waiting={waiting} onWaiting={onWaiting}
                failed={failed} addFailed={addFailed} removeFailed={removeFailed} retry={retry} onRetryTaken={onRetryTaken} />
            )}
            {view === 'receive' && <ReceiveTab asn={doc} checker={checker} notify={notify} />}
            {view === 'sku' && (
              <div className="bg-white rounded-lg border border-gray-200 shadow-sm overflow-hidden">
                <div className="flex items-center justify-between gap-2 p-3 bg-gray-100">
                  <span className="text-xs font-bold text-gray-700">{detail!.items.length} SKU · {r2(detail!.items.reduce((s, i) => s + Number(i.expected_qty), 0))} BOX (sesuai surat jalan)</span>
                  <button onClick={() => setForm({ initial: detail })} className={BTN_GHOST}>✏️ Edit SKU</button>
                </div>
                <div className="overflow-x-auto">
                <table className="w-full min-w-[28rem] text-xs">
                  <thead className="bg-gray-900 text-white"><tr><th className="p-2 text-left">#</th><th className="p-2 text-left">SKU</th><th className="p-2 text-left">Type</th><th className="p-2 text-left">Deskripsi</th><th className="p-2 text-right">Qty</th></tr></thead>
                  <tbody>
                    {detail!.items.length === 0 && <tr><td colSpan={5} className="p-4 text-center text-gray-500">Belum ada SKU. Klik Edit SKU untuk mengisi dari surat jalan.</td></tr>}
                    {detail!.items.map((it, i) => (
                      <tr key={it.id ?? it.sku} className="border-b">
                        <td className="p-2 text-gray-400">{i + 1}</td>
                        <td className="p-2 font-mono font-bold">{it.sku}</td>
                        <td className="p-2 text-gray-500 uppercase">{typeMap.get(it.sku) || '-'}</td>
                        <td className="p-2">{it.description || '-'}</td>
                        <td className="p-2 text-right font-bold tabular-nums">{it.expected_qty} {it.uom}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
                {(doc.created_by || doc.updated_by) && (
                  <p className="p-3 text-[11px] text-gray-500">Dibuat oleh {doc.created_by || '-'}{doc.updated_by && doc.updated_at ? ` · terakhir diubah ${doc.updated_by}, ${new Date(doc.updated_at).toLocaleString('id-ID')}` : ''}</p>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {form && (
        <DocForm key={form.initial?.doc.asn_id ?? 'new'} initial={form.initial} addSkus={form.addSkus}
          skuWeights={skuMap} typeMap={typeMap} whOptions={whOptions} notify={notify}
          onClose={() => setForm(null)} onSaved={onSaved}
          onOpenExisting={id => { setForm(null); openDoc(id); }} />
      )}
      {showUpload && isAdmin && (
        <DocUpload whOptions={whOptions} notify={notify} onClose={() => setShowUpload(false)}
          onDone={() => { setShowUpload(false); loadList(q, status); }} />
      )}
    </PageContainer>
  );
}
