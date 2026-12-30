'use client';
// Modul Moving: daftar plan & sesi manual, lalu per sesi: Scan (operator), Report, Ubah plan (Admin).
import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, Download, Plus, RefreshCw, Upload } from 'lucide-react';
import { PageContainer, PageHeader } from '@/components/ui/Page';
import { SegmentedTabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD_LG } from '@/components/ui/styles';
import { api } from '@/lib/apiClient';
import { canAccessModule, type AuthenticatedUser } from '@/lib/auth/rbac';
import { remainingQty, type MovingDetail, type MovingJob } from '@/lib/moving';
import { BackBar, ConfirmDialog, DccCard, StatusWord, dropScan, fmtDate, fmtDateTime, fmtNum } from '@/components/dcc/ui';
import { LotStatus, ProgressBar } from '@/components/scanner/ScanStage';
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
  const [listFailed, setListFailed] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const [rev, setRev] = useState(0);
  const { failed, add: addFailed, remove: removeFailed } = useFailedScans<MovingScanCtx>(MOVING_FAILED_KEY);

  const canScan = !!user && canAccessModule(user.role, 'movingScan');
  const canPlan = !!user && canAccessModule(user.role, 'movingPlan');

  const loadJobs = useCallback(async () => {
    try { setJobs((await api<{ jobs: MovingJob[] }>('/api/moving/jobs')).jobs); setListFailed(false); }
    catch (e) { setListFailed(true); notify((e as Error).message, 'error'); }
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
      setRev(r => r + 1);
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

  const backlog = <ScanBacklog waiting={0} failed={failed.filter(f => f.ctx.jobId !== scanJobId)} onRetry={f => void retryFailed(f)} onRemove={removeFailed} describe={describeMovingScan} />;
  const reloadBtn = <button type="button" onClick={() => void reload()} disabled={busy} className={BTN_SECONDARY}><RefreshCw size={18} aria-hidden className={busy ? 'motion-safe:animate-spin' : ''} /> Muat ulang</button>;
  const jobActions = (
    <>
      {reloadBtn}
      {canChangeStatus && <button type="button" onClick={askStatus} disabled={busy} className={BTN_SECONDARY}>{isOpen ? (job.mode === 'PLAN' ? 'Tutup plan' : 'Selesai') : 'Buka kembali'}</button>}
    </>
  );
  const jobInfo = job && (
    <p className="text-note text-mute">
      {job.mode === 'PLAN' ? `Plan ${job.plan_level === 'SN' ? 'per SN ' : ''}versi ${job.version}` : 'Manual, tanpa plan'} · {isOpen ? 'berjalan' : `ditutup ${fmtDateTime(job.closed_at)}`} · dibuat {job.created_by ?? '-'}, {fmtDateTime(job.created_at)}
    </p>
  );

  return (
    <PageContainer width="wide" className={job || creating ? '!px-0 !pt-0' : ''}>
      {toast}
      {(job || creating) && (
        <>
          <BackBar label="Daftar moving" onBack={back}>
            <h1 className={`min-w-0 flex-1 text-lead font-extrabold ${current === 'scan' ? 'truncate' : 'py-2 [overflow-wrap:anywhere]'}`}>{job ? job.name : 'Plan moving baru'}</h1>
          </BackBar>
          {!creating && tabs.length > 1 && <SegmentedTabs ariaLabel="Menu moving" items={tabs} value={current} onChange={t => { setTab(t); if (t !== 'scan') void reload(); }} />}
        </>
      )}
      {(job || creating) ? <div className="px-3 [&:not(:empty)]:pt-3 sm:px-4">{backlog}</div> : (
        <>
          <PageHeader title="Moving" description="Pindah box antar lokasi dengan scan per serial number" />
          {backlog}
        </>
      )}

      {creating && <div className="px-3 pt-3 sm:px-4"><PlanEditor notify={notify} onSaved={id => { setCreating(false); void open(id, 'report'); }} /></div>}

      {!creating && !job && (
        <div className="space-y-4">
          {canScan && (
            <div className="flex flex-wrap gap-2">
              {canPlan && <button type="button" onClick={() => setCreating(true)} className={`${BTN_PRIMARY} min-h-12 flex-auto sm:flex-none`}><Upload size={18} aria-hidden /> Upload plan</button>}
              <button type="button" onClick={() => setManualOpen(true)} className={`${canPlan ? BTN_SECONDARY : BTN_PRIMARY} min-h-12 flex-auto sm:flex-none`}><Plus size={18} aria-hidden /> Moving manual</button>
              {canPlan && <button type="button" onClick={() => void downloadTemplate()} className={`${BTN_SECONDARY} min-h-12 flex-auto sm:flex-none`}><Download size={18} aria-hidden /> Template Excel</button>}
            </div>
          )}
          <DccCard title="Plan & sesi moving" actions={reloadBtn}>
            {!jobs ? <p className="py-6 text-center text-body text-mute">{listFailed ? 'Daftar belum bisa dimuat. Tekan Muat ulang.' : 'Memuat...'}</p> : jobs.length === 0 ? <p className="py-6 text-center text-body text-mute">Belum ada moving.</p> : (
              <ul>
                {jobs.map(j => (
                  <li key={j.id} className="border-b border-line">
                    <button type="button" disabled={busy} onClick={() => void open(j.id, canScan && j.status === 'OPEN' ? 'scan' : 'report')}
                      className="flex min-h-16 w-full items-center gap-3 py-2.5 text-left -outline-offset-4 hover:bg-soft disabled:opacity-50">
                      <span className="min-w-0 flex-1">
                        <span className="block text-lead font-extrabold">{j.name}</span>
                        <span className="mt-0.5 block text-body tabular-nums">
                          {j.mode === 'PLAN' ? <><b>{fmtNum(j.scanned)}</b> / {fmtNum(j.plan_qty)} box</> : <><b>{fmtNum(j.scanned)}</b> box · manual</>}
                        </span>
                        {j.mode === 'PLAN' && <ProgressBar pct={j.plan_qty ? (j.scanned / j.plan_qty) * 100 : 0} className="mt-1 !h-1.5 max-w-xs" />}
                        <span className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                          <LotStatus tone={j.status === 'OPEN' ? 'part' : 'open'}>{j.status === 'OPEN' ? 'Berjalan' : 'Ditutup'}</LotStatus>
                          {j.off_plan > 0 && <StatusWord tone="error">{fmtNum(j.off_plan)} tidak sesuai</StatusWord>}
                          {j.to_check > 0 && <StatusWord tone="warning">{fmtNum(j.to_check)} perlu cek</StatusWord>}
                        </span>
                        <span className="mt-1 block text-note text-mute">
                          {j.mode === 'PLAN' ? `${j.plan_level === 'SN' ? 'Plan per SN' : 'Plan'} · IB ${fmtDate(j.ib_as_of_date)} · ` : ''}{j.created_by ?? '-'}, {fmtDateTime(j.created_at)}
                        </span>
                      </span>
                      <ChevronRight size={24} aria-hidden className="shrink-0" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </DccCard>
        </div>
      )}

      {detail && job && !creating && (current === 'scan' ? (
        <>
          <ScanTab key={job.id} detail={detail} rev={rev} onDetail={setDetail} onReload={reload} notify={notify} paused={statusAsk} onWaiting={setWaiting}
            failed={failed.filter(f => f.ctx.jobId === job.id)} onFail={addFailed} onRemoveFailed={removeFailed} actions={jobActions} />
          <div className="px-3 pt-4 sm:px-4">{jobInfo}</div>
        </>
      ) : (
        <div className="px-3 pt-3 sm:px-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">{jobInfo}<div className="flex flex-wrap gap-2">{jobActions}</div></div>
          {current === 'report' && <ReportTab detail={detail} notify={notify} />}
          {current === 'plan' && <PlanEditor key={`${job.id}-${job.version}`} detail={detail} notify={notify} onSaved={id => void open(id, 'report')} />}
        </div>
      ))}

      <ConfirmDialog open={manualOpen} title="Moving manual" confirmLabel="Mulai scan" busy={busy} blocked={!reason.trim()}
        body="Tanpa plan dari admin. Isi alasan supaya jelas di report." onConfirm={() => void startManual()} onClose={() => setManualOpen(false)} onScanInField={scan => setReason(dropScan(scan))}>
        <input autoFocus value={reason} onChange={e => setReason(e.target.value)} maxLength={120} placeholder="mis. Kosongkan stok lama B003" aria-label="Alasan moving" className={`${FIELD_LG} mt-3 text-body`} />
      </ConfirmDialog>
      <ConfirmDialog open={statusAsk} busy={busy} onConfirm={() => void changeStatus()} onClose={() => setStatusAsk(false)}
        title={isOpen ? (job?.mode === 'PLAN' ? 'Tutup plan ini?' : 'Selesaikan moving ini?') : 'Buka kembali sesi ini?'}
        confirmLabel={isOpen ? 'Ya, tutup' : 'Ya, buka'}
        body={!isOpen ? 'Operator bisa scan lagi di sesi ini.'
          : job?.mode === 'PLAN' && rest > 0 ? <><b>{fmtNum(rest)} box</b> belum ter-scan dan akan tercatat <b>Belum dipindah</b>.</> : 'Scan tidak bisa ditambah lagi setelah ditutup.'} />
    </PageContainer>
  );
}
