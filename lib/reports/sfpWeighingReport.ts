// lib/reports/sfpWeighingReport.ts - SERVER ONLY. Data penimbangan SFP untuk report evidence PUBLIK (/r/<token>/timbang)
// dan ringkasan di laporan bukti pengiriman per PO + template WA.
// Sama dengan evidenceData: TIDAK ADA nama user/checker dan serial number di DTO publik.
import 'server-only';
import { supabaseAdmin as db } from '@/lib/supabaseAdmin';
import { SFP_PHOTOS_TABLE, SFP_WEIGHING_TABLE, recordCalc, type SfpPhotoCategory, type SfpRecord, type SfpStatus } from '@/lib/sfpWeighing';

export interface SfpWeighingSummary { boxes: number; ok: number; notOk: number; photosWeight: number; photosBottom: number }

export interface SfpPublicBox {
  item: string; net: number; actual: number; actualNet: number | null; gap: number | null; gapPct: number | null;
  top: number | null; bottom: number | null; status: SfpStatus; weighedAt: string;
}
export interface SfpPublicPhoto { url: string; category: SfpPhotoCategory; takenAt: string }
export interface SfpWeighingPublic { summary: SfpWeighingSummary; tolerancePct: number | null; boxes: SfpPublicBox[]; photos: SfpPublicPhoto[] }

const missingTable = (e: { message?: string; code?: string } | null) =>
  !!e && (/sfp_weighing/.test(e.message || '') || e.code === '42P01' || e.code === 'PGRST205');

async function fetchRows(po: string, rit: string) {
  const [w, p] = await Promise.all([
    db.from(SFP_WEIGHING_TABLE).select('*').eq('po_number', po).eq('arrival_time', rit).order('weighed_at').order('id'),
    db.from(SFP_PHOTOS_TABLE).select('photo_url, category, created_at').eq('po_number', po).eq('arrival_time', rit).order('created_at').order('id'),
  ]);
  if (w.error && !missingTable(w.error)) throw w.error;
  if (p.error && !missingTable(p.error)) throw p.error;
  return { recs: (w.data || []) as SfpRecord[], photos: (p.data || []) as { photo_url: string; category: SfpPhotoCategory; created_at: string }[] };
}

const summarize = (recs: SfpRecord[], photos: { category: SfpPhotoCategory }[]): SfpWeighingSummary => {
  const ok = recs.filter(r => r.status === 'OK').length;
  return {
    boxes: recs.length, ok, notOk: recs.length - ok,
    photosWeight: photos.filter(p => p.category === 'WEIGHT').length,
    photosBottom: photos.filter(p => p.category === 'BOTTOM').length,
  };
};

export async function loadSfpWeighingSummary(po: string, rit: string): Promise<SfpWeighingSummary> {
  const { recs, photos } = await fetchRows(po, rit);
  return summarize(recs, photos);
}

export async function loadSfpWeighingPublic(po: string, rit: string): Promise<SfpWeighingPublic> {
  const { recs, photos } = await fetchRows(po, rit);
  return {
    summary: summarize(recs, photos),
    tolerancePct: recs.length ? Number(recs[0].tolerance_pct) : null,
    boxes: recs.map(r => {
      const c = recordCalc(r);
      return {
        item: r.item, net: Number(r.net_weight_kg), actual: Number(r.actual_weight_kg),
        actualNet: c?.actualNetWeight ?? null, gap: c?.gap ?? null, gapPct: c?.gapPct ?? null,
        top: c?.top ?? null, bottom: c?.bottom ?? null, status: r.status, weighedAt: r.weighed_at,
      };
    }),
    photos: photos.map(p => ({ url: p.photo_url, category: p.category, takenAt: p.created_at })),
  };
}

/** Teks ringkas untuk template WA / report: "12 box (OK 11 · NOT OK 1), foto berat 4 · bottom 6" */
export function sfpWeighingText(s: SfpWeighingSummary | null): string {
  if (!s) return '';
  if (s.boxes === 0 && s.photosWeight + s.photosBottom === 0) return 'tidak ada (tidak ditimbang)';
  const box = s.boxes > 0 ? `${s.boxes} box (OK ${s.ok}${s.notOk ? ` · NOT OK ${s.notOk}` : ''})` : 'belum ada box ditimbang';
  const foto = s.photosWeight + s.photosBottom > 0 ? `foto berat ${s.photosWeight} · bottom ${s.photosBottom}` : 'foto penimbangan belum ada';
  return `${box}, ${foto}`;
}
