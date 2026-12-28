'use client';
// Modul Moving: daftar plan & sesi manual, lalu per sesi: Scan (operator), Report, Ubah plan (Admin).
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Download, Plus, RefreshCw, Upload } from 'lucide-react';
import { PageContainer, PageHeader } from '@/components/ui/Page';
import { SegmentedTabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD } from '@/components/ui/styles';
import { api } from '@/lib/apiClient';
import { canAccessModule, type AuthenticatedUser } from '@/lib/auth/rbac';
import { remainingQty, type MovingDetail, type MovingJob } from '@/lib/moving';
import { ConfirmDialog, DccCard, dropScan, fmtDate, fmtDateTime, fmtNum } from '@/components/dcc/ui';
import ScanBacklog, { useFailedScans, type FailedScan } from '@/components/scan/ScanBacklog';
import { MOVING_FAILED_KEY, describeMovingScan, postMovingScan, type MovingScanCtx } from '@/components/moving/postScan';
import { PlanEditor, downloadTemplate } from '@/components/moving/PlanEditor';
import { ReportTab } from '@/components/moving/ReportTab';
import { ScanTab } from '@/components/moving/ScanTab';

type Tab = 'scan' | 'report' | 'plan';

export default function MovingClient() {
  const { notify, toast } = useToast();
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [jobs, setJobs] = useState<MovingJob[] | null>(null);
  const [detail, setDetail] = useState<MovingDetail | null>(null);
  const [tab, setTab] = useState<Tab>('report');
  const [creating, setCreating] = useState(false);
  const [reason, setReason] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [statusAsk, setStatusAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const { failed, add: addFailed, remove: removeFailed } = useFailedScans<MovingScanCtx>(MOVING_FAILED_KEY);

  const canScan = !!user && canAccessModule(user.role, 'movingScan');
  const canPlan = !!user && canAccessModule(user.role, 'movingPlan');

  const loadJobs = useCallback(async () => {
    try { setJobs((await api<{ jobs: MovingJob[] }>('/api/moving/jobs')).jobs); }
    catch (e) { notify((e as Error).message, 'error'); }
  }, [notify]);

  useEffect(() => {
    fetch('/api/auth/session', { cache: 'no-store' }).then(r => r.json()).then(d => setUser(d.user ?? null)).catch(() => setUser(null));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadJobs();
  }, [loadJobs]);

  const open = useCallback(async (id: number, next?: Tab) => {
    setBusy(true);
    try {
      const d = await api<MovingDetail>(`/api/moving/jobs/${id}`);
      setDetail(d);
      if (next) setTab(next);
    } catch (e) { notify((e as Error).message, 'error'); } finally { setBusy(false); }
  }, [notify]);

  const jobId = detail?.job.id;
  // Jawaban yang datang setelah pindah sesi / kembali ke daftar tidak boleh membuka lagi sesi lama
  const reload = useCallback(async () => {
    if (!jobId) return loadJobs();
    setBusy(true);
    try {
      const d = await api<MovingDetail>(`/api/moving/jobs/${jobId}`);
      setDetail(cur => (cur?.job.id === jobId ? d : cur));
    } catch (e) { notify((e as Error).message, 'error'); } finally { setBusy(false); }
  }, [jobId, loadJobs, notify]);

  const back = () => { setDetail(null); setCreating(false); void loadJobs(); };

  const startManual = async () => {
    setBusy(true);
    try {
      const { id } = await api<{ id: number }>('/api/moving/jobs', { method: 'POST', json: { reason } });
      setReason(''); setManualOpen(false);
      await open(id, 'scan');
    } catch (e) { notify((e as Error).message, 'error'); } finally { setBusy(false); }
  };

  const job = detail?.job;
  const isOpen = job?.status === 'OPEN';

  const askStatus = () => {
    const unsaved = failed.filter(f => f.ctx.jobId === job?.id).length;
    if (isOpen && waiting > 0) return notify('Tunggu, scan masih dikirim.', 'warning');
    if (isOpen && unsaved > 0) return notify(`${unsaved} box BELUM tersimpan. Kirim ulang atau hapus dulu.`, 'error');
    setStatusAsk(true);
  };

  // Kirim ulang untuk sesi yang layar scan-nya tidak terbuka; layar scan punya antreannya sendiri
  const retryFailed = async (f: FailedScan<MovingScanCtx>) => {
    try {
      const { res, already } = await postMovingScan(f.ctx, f.raw, true);
      if (res.status !== 'SAVED' && !already) {
        addFailed({ raw: f.raw, label: f.label, ctx: f.ctx, reason: 'Perlu konfirmasi. Buka sesi ini, tab Scan, lalu Kirim ulang.' });
        return;
      }
      removeFailed(f.id);
      notify(`${f.raw} tersimpan di ${f.ctx.dest}.`);
      await reload();
    } catch (e) { addFailed({ raw: f.raw, label: f.label, ctx: f.ctx, reason: (e as Error).message }); }
  };

  const changeStatus = async () => {
    if (!job) return;
    setBusy(true);
    try {
      await api(`/api/moving/jobs/${job.id}/status`, { method: 'POST', json: { status: isOpen ? 'CLOSED' : 'OPEN' } });
      notify(isOpen ? 'Sesi moving ditutup.' : 'Sesi moving dibuka kembali.');
      setStatusAsk(false);
      await open(job.id, 'report');
    } catch (e) { notify((e as Error).message, 'error'); } finally { setBusy(false); }
  };

  const tabs = job ? [
    ...(canScan && isOpen ? [{ key: 'scan' as Tab, label: 'Scan' }] : []),
    { key: 'report' as Tab, label: 'Report' },
    ...(canPlan && isOpen && job.mode === 'PLAN' ? [{ key: 'plan' as Tab, label: 'Ubah plan' }] : []),
  ] : [];
  const current = tabs.some(t => t.key === tab) ? tab : 'report';
  const scanJobId = !creating && current === 'scan' ? job?.id : undefined;
  const canChangeStatus = !!job && (isOpen ? (job.mode === 'PLAN' ? canPlan : canScan) : canPlan);
  const rest = job ? remainingQty(detail.lines) : 0;

  return (
    <PageContainer width="wide">
      {toast}
      <PageHeader
        title={job ? job.name : creating ? 'Plan moving baru' : 'Moving'}
        description={job
          ? `${job.mode === 'PLAN' ? `Plan ${job.plan_level === 'SN' ? 'per SN ' : ''}versi ${job.version}` : 'Manual, tanpa plan'} · ${isOpen ? 'berjalan' : `ditutup ${fmtDateTime(job.closed_at)}`} · dibuat ${job.created_by ?? '-'}, ${fmtDateTime(job.created_at)}`
          : 'Pindah box antar lokasi dengan scan per serial number'}
        actions={
          <>
            {(job || creating) && <button type="button" onClick={back} className={BTN_SECONDARY}><ArrowLeft size={14} aria-hidden /> Daftar moving</button>}
            {!creating && <button type="button" onClick={() => void reload()} disabled={busy} className={BTN_SECONDARY}><RefreshCw size={14} aria-hidden className={busy ? 'animate-spin' : ''} /> Muat ulang</button>}
            {canChangeStatus && <button type="button" onClick={askStatus} disabled={busy} className={BTN_SECONDARY}>{isOpen ? (job.mode === 'PLAN' ? 'Tutup plan' : 'Selesai') : 'Buka kembali'}</button>}
          </>
        }
      />

      <ScanBacklog waiting={0} failed={failed.filter(f => f.ctx.jobId !== scanJobId)} onRetry={f => void retryFailed(f)} onRemove={removeFailed} describe={describeMovingScan} />

      {creating && <PlanEditor notify={notify} onSaved={id => { setCreating(false); void open(id, 'report'); }} />}

      {!creating && !job && (
        <div className="space-y-3">
          {canScan && (
            <DccCard title="Mulai moving" actions={canPlan && <button type="button" onClick={() => void downloadTemplate()} className={BTN_SECONDARY}><Download size={14} aria-hidden /> Template Excel</button>}>
              <div className="flex flex-wrap gap-2">
                {canPlan && <button type="button" onClick={() => setCreating(true)} className={BTN_PRIMARY}><Upload size={14} aria-hidden /> Upload plan</button>}
                <button type="button" onClick={() => setManualOpen(true)} className={canPlan ? BTN_SECONDARY : BTN_PRIMARY}><Plus size={14} aria-hidden /> Moving manual</button>
              </div>
            </DccCard>
          )}
          <DccCard title="Plan & sesi moving">
            {!jobs ? <p className="text-sm text-gray-400">Memuat...</p> : jobs.length === 0 ? <p className="text-sm text-gray-600">Belum ada moving.</p> : (
              <ul className="divide-y divide-gray-100">
                {jobs.map(j => (
                  <li key={j.id}>
                    <button type="button" disabled={busy} onClick={() => void open(j.id, canScan && j.status === 'OPEN' ? 'scan' : 'report')}
                      className="flex min-h-14 w-full items-center gap-3 px-1 py-2 text-left hover:bg-gray-50 disabled:opacity-50">
                      <span className="min-w-0 flex-1">
                        <span className="block font-bold text-gray-900">{j.name}</span>
                        <span className="block text-[11px] text-gray-500">
                          {j.mode === 'PLAN' ? `${j.plan_level === 'SN' ? 'Plan per SN' : 'Plan'} · ${fmtNum(j.scanned)} dari ${fmtNum(j.plan_qty)} box · IB ${fmtDate(j.ib_as_of_date)}` : `Manual · ${fmtNum(j.scanned)} box`} · {j.created_by ?? '-'}, {fmtDateTime(j.created_at)}
                        </span>
                      </span>
                      {j.off_plan > 0 && <span className="shrink-0 rounded bg-red-600 px-1.5 py-0.5 text-[11px] font-bold text-white">{fmtNum(j.off_plan)} tidak sesuai</span>}
                      {j.to_check > 0 && <span className="shrink-0 rounded bg-amber-300 px-1.5 py-0.5 text-[11px] font-bold text-gray-900">{fmtNum(j.to_check)} perlu cek</span>}
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${j.status === 'OPEN' ? 'bg-blue-600 text-white' : 'bg-gray-200 text-gray-700'}`}>{j.status === 'OPEN' ? 'Berjalan' : 'Ditutup'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </DccCard>
        </div>
      )}

      {detail && job && !creating && (
        <>
          {tabs.length > 1 && <SegmentedTabs className="mb-3" fullWidth={false} ariaLabel="Menu moving" items={tabs} value={current} onChange={t => { setTab(t); if (t !== 'scan') void reload(); }} />}
          {current === 'scan' && (
            <ScanTab key={job.id} detail={detail} onDetail={setDetail} onReload={reload} notify={notify} paused={statusAsk} onWaiting={setWaiting}
              failed={failed.filter(f => f.ctx.jobId === job.id)} onFail={addFailed} onRemoveFailed={removeFailed} />
          )}
          {current === 'report' && <ReportTab detail={detail} notify={notify} />}
          {current === 'plan' && <PlanEditor key={`${job.id}-${job.version}`} detail={detail} notify={notify} onSaved={id => void open(id, 'report')} />}
        </>
      )}

      <ConfirmDialog open={manualOpen} title="Moving manual" confirmLabel="Mulai scan" busy={busy || !reason.trim()}
        body="Tanpa plan dari admin. Isi alasan supaya jelas di report." onConfirm={() => void startManual()} onClose={() => setManualOpen(false)} onScanInField={scan => setReason(dropScan(scan))}>
        <input autoFocus value={reason} onChange={e => setReason(e.target.value)} maxLength={120} placeholder="mis. Kosongkan stok lama B003" aria-label="Alasan moving" className={`${FIELD} mt-3 text-base`} />
      </ConfirmDialog>
      <ConfirmDialog open={statusAsk} busy={busy} onConfirm={() => void changeStatus()} onClose={() => setStatusAsk(false)}
        title={isOpen ? (job?.mode === 'PLAN' ? 'Tutup plan ini?' : 'Selesaikan moving ini?') : 'Buka kembali sesi ini?'}
        confirmLabel={isOpen ? 'Ya, tutup' : 'Ya, buka'}
        body={!isOpen ? 'Operator bisa scan lagi di sesi ini.'
          : job?.mode === 'PLAN' && rest > 0 ? <><b>{fmtNum(rest)} box</b> belum ter-scan dan akan tercatat <b>Belum dipindah</b>.</> : 'Scan tidak bisa ditambah lagi setelah ditutup.'} />
    </PageContainer>
  );
}
