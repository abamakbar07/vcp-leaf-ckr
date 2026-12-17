'use client';
// Heatmap denah gudang DCC: satu bingkai per denah (HMS, PM03, PM001, SFP01, SFP02, FJKT, FSUB, ...).
// Susunan sel dari config/dccLayouts.ts, warna dari mode yang dipilih. Klik sel = pilih lokasi.
import { memo, useMemo } from 'react';
import { buildLayout, shortLabel, sortLayouts, type DccStrip } from '@/config/dccLayouts';
import type { DccLocRow } from '@/lib/dcc';
import { DEFAULT_CAPACITY, HEAT, accuracyColor, heatGradient, type HeatMode } from './ui';

const selisihOf = (l: DccLocRow) => (l.n_beda_lokasi ?? 0) + (l.n_beda_wh ?? 0) + (l.n_tak_dikenal ?? 0) + (l.n_tidak_ditemukan ?? 0);

function look(l: DccLocRow, mode: HeatMode): { bg: string; text: string; dim: boolean } {
  const off = !l.active || !l.included || !l.in_cycle;
  if (mode === 'isi') return { bg: l.active ? heatGradient(l.ib_boxes / DEFAULT_CAPACITY) : HEAT.gray, text: String(l.ib_boxes), dim: !l.active };
  if (off) return { bg: HEAT.gray, text: '', dim: true };
  if (l.status === 'SEDANG') return { bg: HEAT.blue, text: mode === 'status' ? String(l.scanned ?? 0) : '…', dim: false };
  if (l.status !== 'SELESAI') return { bg: HEAT.gray, text: '', dim: false };
  if (mode === 'status') return { bg: HEAT.green, text: String(l.scanned ?? 0), dim: false };
  if (mode === 'akurasi') return { bg: accuracyColor(l.accuracy), text: l.accuracy === null ? '' : String(Math.floor(l.accuracy)), dim: false };
  const s = selisihOf(l);
  return { bg: s === 0 ? HEAT.white : heatGradient(0.25 + Math.min(s, 12) / 16), text: String(s), dim: false };
}

function Cell({ loc, id, mode, horizontal, valueFirst, selected, today, onPick }: {
  loc: DccLocRow | undefined; id: string; mode: HeatMode; horizontal?: boolean; valueFirst?: boolean;
  selected: boolean; today: string; onPick: (id: string) => void;
}) {
  if (!loc) return null;
  const { bg, text, dim } = look(loc, mode);
  const planned = loc.planned_date === today && loc.status !== 'SELESAI';
  const title = `${id}${!loc.active ? ' (tidak aktif)' : !loc.included ? ' (tidak ikut DCC)' : ''}`;
  const value = (
    <span className={`block text-right font-bold tabular-nums text-gray-900 ${horizontal ? 'w-6 px-0 py-0.5 text-center text-[10px]' : 'w-8 px-1 py-0.5 text-[11px]'} ${planned ? 'ring-2 ring-inset ring-blue-600' : ''}`}
      style={{ backgroundColor: bg, backgroundImage: !loc.active ? 'repeating-linear-gradient(45deg,transparent 0 3px,rgba(0,0,0,.12) 3px 5px)' : undefined, color: '#111827' }}>
      {text || '\u00a0'}
    </span>
  );
  return (
    <button type="button" title={title} onClick={() => onPick(id)}
      className={`group flex items-stretch text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${horizontal ? (valueFirst ? 'flex-col-reverse' : 'flex-col') : ''} ${selected ? 'outline outline-2 outline-amber-500' : ''} ${dim ? 'opacity-60' : ''}`}>
      <span className={`whitespace-nowrap text-[11px] leading-none text-gray-700 group-hover:text-blue-700 ${horizontal ? 'mx-auto h-12 py-1 [writing-mode:vertical-rl] rotate-180' : 'w-12 px-1 py-[3px]'}`}>{shortLabel(id)}</span>
      {value}
      {!horizontal && <span className="w-3 pl-0.5 pt-0.5 text-[10px] italic text-gray-400">{loc.attempts > 1 ? loc.attempts - 1 : ''}</span>}
    </button>
  );
}

function Strip({ strip, byId, ...rest }: { strip: DccStrip; byId: Map<string, DccLocRow>; mode: HeatMode; selected: string | null; today: string; onPick: (id: string) => void }) {
  if (strip.dir === 'stack') {
    return <div className="flex flex-col gap-2.5">{(strip.parts || []).map((p, i) => <Strip key={i} strip={p} byId={byId} {...rest} />)}</div>;
  }
  const horizontal = strip.dir === 'row';
  return (
    <div className={`flex gap-px ${horizontal ? 'flex-row items-end' : 'flex-col'}`}>
      {strip.cells.map((id, i) => id === null
        ? <div key={`g${i}`} className={horizontal ? 'w-2.5' : 'h-2.5'} />
        : <Cell key={id} id={id} loc={byId.get(id)} mode={rest.mode} horizontal={horizontal} valueFirst={strip.valueFirst} selected={rest.selected === id} today={rest.today} onPick={rest.onPick} />)}
    </div>
  );
}

function DccHeatmapInner({ locations, mode, layoutFilter, selected, today, onPick }: {
  locations: DccLocRow[]; mode: HeatMode; layoutFilter: string; selected: string | null; today: string; onPick: (id: string) => void;
}) {
  const byId = useMemo(() => new Map(locations.map(l => [l.location_id, l])), [locations]);
  const views = useMemo(() => {
    const groups = new Map<string, string[]>();
    locations.forEach(l => { if (!groups.has(l.layout)) groups.set(l.layout, []); groups.get(l.layout)!.push(l.location_id); });
    return sortLayouts([...groups.keys()]).filter(k => !layoutFilter || k === layoutFilter).map(k => {
      const ids = groups.get(k)!;
      const inc = locations.filter(l => l.layout === k && l.active && l.included);
      return { view: buildLayout(k, ids), excluded: inc.length === 0 };
    });
  }, [locations, layoutFilter]);

  if (views.length === 0) return <div className="p-6 text-center text-xs text-gray-400">Belum ada master lokasi. Admin perlu import master lokasi dulu.</div>;

  return (
    <div className="flex flex-wrap items-start gap-3 overflow-x-auto pb-2">
      {views.map(({ view, excluded }) => (
        <div key={view.key} className="rounded bg-slate-800 px-1.5 pb-1.5">
          <div className="px-1 py-1 text-center text-xs font-extrabold text-white">{view.key}{excluded ? ' (tidak ikut DCC)' : ''}</div>
          <div className="flex flex-col gap-3 bg-white p-2">
            {view.sections.map((sec, si) => (
              <div key={si} className="flex items-start gap-3">
                {sec.map((st, i) => <Strip key={i} strip={st} byId={byId} mode={mode} selected={selected} today={today} onPick={onPick} />)}
              </div>
            ))}
            {view.outside.length > 0 && (
              <div className="border-t border-dashed border-gray-300 pt-1.5">
                <div className="mb-1 text-[10px] font-semibold text-gray-500">Di luar denah</div>
                <div className="flex max-w-md flex-wrap gap-x-3 gap-y-px">
                  {view.outside.map(id => <Cell key={id} id={id} loc={byId.get(id)} mode={mode} selected={selected === id} today={today} onPick={onPick} />)}
                </div>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export const DccHeatmap = memo(DccHeatmapInner);
