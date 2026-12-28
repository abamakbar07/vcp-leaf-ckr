'use client';
// Heatmap denah gudang DCC: satu bingkai per denah (HMS, PM03, PM001, SFP01, SFP02, FJKT, FSUB, ...).
// Susunan sel dari config/dccLayouts.ts, warna dari mode yang dipilih. Klik sel = pilih lokasi.
import { memo, useMemo } from 'react';
import { buildLayout, shortLabel, sortLayouts, type DccStrip } from '@/config/dccLayouts';
import { DCC_STATUS_LABEL, type DccLocRow } from '@/lib/dcc';
import { DEFAULT_CAPACITY, HEAT, HEAT_HALF, accuracyColor, heatGradient, type HeatMode } from './ui';

const selisihOf = (l: DccLocRow) => (l.n_beda_lokasi ?? 0) + (l.n_beda_wh ?? 0) + (l.n_tak_dikenal ?? 0) + (l.n_tidak_ditemukan ?? 0);

function look(l: DccLocRow, mode: HeatMode): { bg: string; text: string; dim: boolean } {
  const off = !l.active || !l.included || !l.in_cycle;
  if (mode === 'isi') return { bg: l.active ? heatGradient(l.ib_boxes / DEFAULT_CAPACITY) : HEAT.gray, text: String(l.ib_boxes), dim: !l.active };
  if (off) return { bg: HEAT.gray, text: '', dim: true };
  if (l.status === 'SEDANG') return { bg: HEAT_HALF, text: mode === 'status' ? String(l.scanned ?? 0) : '…', dim: false };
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
  const title = `${id}, ${DCC_STATUS_LABEL[loc.status ?? 'BELUM']}${!loc.active ? ' (tidak aktif)' : !loc.included ? ' (tidak ikut DCC)' : ''}${planned ? ', rencana hari ini' : ''}`;
  const value = (
    <span className={`flex items-center font-bold tabular-nums text-on-gold ${horizontal ? 'h-7 w-7 justify-center text-xs' : 'h-7 w-9 justify-end px-1 text-xs'} ${planned ? 'shadow-[inset_0_0_0_1px_#fff,inset_0_0_0_4px_var(--on-gold)]' : ''}`}
      style={{ background: !loc.active ? `repeating-linear-gradient(45deg,transparent 0 3px,rgba(0,0,0,.25) 3px 5px), ${bg}` : bg }}>
      {text || '\u00a0'}
    </span>
  );
  return (
    <button type="button" data-heat title={title} aria-pressed={selected} onClick={() => onPick(id)}
      className={`flex items-stretch text-left hover:bg-soft ${horizontal ? (valueFirst ? 'flex-col-reverse' : 'flex-col') : ''} ${selected ? 'outline-3 outline-focus' : ''}`}>
      <span className={`whitespace-nowrap text-xs leading-none ${dim ? 'text-mute line-through' : 'text-ink'} ${horizontal ? 'mx-auto h-12 py-1 [writing-mode:vertical-rl] rotate-180' : 'flex w-12 items-center px-1'}`}>{shortLabel(id)}</span>
      {value}
      {!horizontal && <span className="w-3.5 self-center pl-0.5 text-xs italic text-mute">{loc.attempts > 1 ? loc.attempts - 1 : ''}</span>}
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

  if (views.length === 0) return <div className="p-6 text-center text-body text-mute">Belum ada master lokasi. Admin perlu import master lokasi dulu.</div>;

  return (
    <div className="flex flex-wrap items-start gap-4">
      {views.map(({ view, excluded }) => (
        <div key={view.key} className="max-w-full border-2 border-ink">
          <div className="bg-ink px-2 py-1 text-center text-note font-extrabold text-page">{view.key}{excluded ? ' (tidak ikut DCC)' : ''}</div>
          <div className="flex flex-col gap-3 overflow-x-auto p-2">
            {view.sections.map((sec, si) => (
              <div key={si} className="flex items-start gap-3">
                {sec.map((st, i) => <Strip key={i} strip={st} byId={byId} mode={mode} selected={selected} today={today} onPick={onPick} />)}
              </div>
            ))}
            {view.outside.length > 0 && (
              <div className="border-t border-dashed border-mute pt-1.5">
                <div className="mb-1 text-note font-semibold text-mute">Di luar denah</div>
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
