// config/dccLayouts.ts - denah heatmap DCC per gudang (dipakai browser & server).
// Denah digambar dari pola nama lokasi `<group>-<prefix>-<lorong><nomor>-01`, meniru heatmap manual tim gudang.
// Lokasi baru yang tidak cocok aturan tetap tampil di bagian "Di luar denah", jadi tidak ada lokasi yang hilang.

/** Satu jalur sel: kolom (label kiri, nilai kanan) atau baris (label tegak). null = jeda/jalan */
export interface DccStrip {
  dir: 'col' | 'row' | 'stack';
  cells: (string | null)[];
  /** baris dengan nilai di atas dan label di bawah (mis. SFP02 E012-E025) */
  valueFirst?: boolean;
  /** dir 'stack': beberapa jalur yang ditumpuk ke bawah (mis. SFP02 D001-D010 lalu baris E001-E006) */
  parts?: DccStrip[];
}

/** Satu bagian denah: beberapa jalur yang berdampingan */
export type DccSection = DccStrip[];

export interface DccLayoutView {
  key: string;
  sections: DccSection[];
  outside: string[];
}

export const DCC_LAYOUT_ORDER = ['HMS', 'PM03', 'PM001', 'SFP01', 'SFP02', 'FJKT', 'FSUB', 'KR02', 'STAGE'];

/** Zone group yang default tidak ikut DCC (tanpa SN / staging yang selalu bergerak) */
export const DCC_DEFAULT_EXCLUDED_GROUPS = ['KR02', 'STAGE'];

export interface ParsedLoc { aisle: string; n: number; code: string }

/** KR04-HMS-A001-01 -> { aisle: 'A', n: 1, code: 'A001' }; KR02-KVL07-01 -> { aisle: 'KVL', n: 7 } */
export function parseLocation(id: string): ParsedLoc {
  const parts = id.split('-');
  const cand = parts.length >= 4 ? parts[2] : parts.length === 3 ? parts[1] : id;
  const m = /^([A-Z]+?)(\d+)$/.exec(cand || '');
  if (!m) {
    const code = id.startsWith('STAGE') ? 'STAGE' : id.startsWith('SORTATION') ? 'SORTATION' : cand || id;
    return { aisle: code, n: 0, code };
  }
  return { aisle: m[1], n: parseInt(m[2], 10), code: cand };
}

/** Denah default saat lokasi diimport */
export function defaultLayout(locationId: string, zoneGroup: string): string {
  const parts = locationId.split('-');
  if (zoneGroup === 'KR04') return 'HMS';
  if (zoneGroup === 'PM01' && /^SFP0\d$/.test(parts[1] || '')) return parts[1];
  return zoneGroup || 'LAINNYA';
}

/** Label singkat sel (A001, QRT01, KVL07, STAGE) */
export const shortLabel = (id: string) => parseLocation(id).code;

type Pick = (aisle: string, from: number, to: number, desc?: boolean) => string[];

const col = (...parts: (string[] | null)[]): DccStrip => ({ dir: 'col', cells: parts.flatMap(p => (p === null ? [null] : p)) });
const row = (cells: string[], valueFirst = false): DccStrip => ({ dir: 'row', cells, valueFirst });

type Builder = (pick: Pick, rest: (aisle?: string) => string[]) => { sections: DccSection[]; outside: string[] };

const BUILDERS: Record<string, Builder> = {
  HMS: pick => ({
    sections: [[
      col(pick('A', 1, 7), null, pick('A', 8, 9), null, pick('A', 10, 11), null, pick('A', 12, 17)),
      col(pick('B', 1, 10), null, pick('B', 11, 20)),
      col(pick('C', 1, 7), null, pick('C', 8, 9), null, pick('C', 10, 11), null, pick('C', 12, 17)),
      col(pick('D', 1, 23)),
    ]],
    outside: [...pick('A', 18, 99), ...pick('B', 21, 99), ...pick('C', 18, 99), ...pick('D', 24, 99)],
  }),
  PM03: (pick, rest) => ({
    sections: [['A', 'B', 'C', 'D'].map(a => col(pick(a, 99, 1, true))), [row(rest('QRT'))]],
    outside: [],
  }),
  PM001: (pick) => ({
    sections: ['H', 'G', 'F', 'E'].map(a => [row(pick(a, 1, 99))]),
    outside: [],
  }),
  SFP01: pick => ({
    sections: [[
      col(pick('A', 1, 8)),
      col(pick('B', 1, 9), null, pick('B', 10, 23)),
      col(pick('C', 1, 9), null, pick('C', 10, 26)),
    ]],
    outside: [...pick('B', 24, 99), ...pick('C', 27, 99)],
  }),
  SFP02: pick => ({
    sections: [
      [
        { dir: 'stack', cells: [], parts: [col(pick('D', 1, 10)), row(pick('E', 1, 6))] },
        col(pick('D', 11, 23), pick('E', 7, 9), null, pick('E', 10, 11)),
      ],
      [row(pick('E', 25, 12, true), true)],
    ],
    outside: [...pick('D', 24, 99), ...pick('E', 26, 99)],
  }),
  FJKT: pick => ({
    sections: [[col(pick('E', 4, 1, true), pick('D', 99, 1, true), pick('C', 99, 1, true), pick('B', 99, 1, true), pick('A', 99, 1, true))]],
    outside: pick('E', 5, 99),
  }),
  FSUB: pick => ({
    sections: [[col(...['E', 'D', 'C', 'B', 'A'].map(a => pick(a, 99, 1, true)))]],
    outside: [],
  }),
  KR02: (_pick, rest) => ({ sections: [[row(rest())]], outside: [] }),
  STAGE: (_pick, rest) => ({ sections: [[row(rest())]], outside: [] }),
};

/** Bangun denah untuk satu layout dari daftar lokasi yang ada */
export function buildLayout(key: string, locationIds: string[]): DccLayoutView {
  const byAisle = new Map<string, Map<number, string>>();
  for (const id of locationIds) {
    const p = parseLocation(id);
    if (!byAisle.has(p.aisle)) byAisle.set(p.aisle, new Map());
    byAisle.get(p.aisle)!.set(p.n, id);
  }
  const used = new Set<string>();
  const pick: Pick = (aisle, from, to) => {
    const m = byAisle.get(aisle);
    if (!m) return [];
    const nums = [...m.keys()];
    const lo = Math.min(from, to), hi = Math.max(from, to);
    const want = nums.filter(n => n >= lo && n <= hi).sort((a, b) => a - b);
    const list = from > to ? want.reverse() : want;
    return list.map(n => m.get(n)!).filter(id => !used.has(id)).map(id => { used.add(id); return id; });
  };
  const rest = (aisle?: string) => {
    const ids = locationIds.filter(id => !used.has(id) && (!aisle || parseLocation(id).aisle === aisle))
      .sort((a, b) => a.localeCompare(b));
    ids.forEach(id => used.add(id));
    return ids;
  };

  const builder = BUILDERS[key];
  let sections: DccSection[];
  let outside: string[];
  if (builder) {
    ({ sections, outside } = builder(pick, rest));
  } else {
    // Denah lain: satu kolom per lorong
    const aisles = [...byAisle.keys()].sort();
    sections = [aisles.map(a => col(pick(a, 1, 9999)))];
    outside = [];
  }
  outside = [...outside, ...rest()];
  const hasCells = (st: DccStrip): boolean => st.cells.some(c => c !== null) || (st.parts || []).some(hasCells);
  sections = sections.map(s => s.filter(hasCells)).filter(s => s.length > 0);
  return { key, sections, outside };
}

/** Urutan denah untuk ditampilkan */
export function sortLayouts(keys: string[]): string[] {
  const idx = (k: string) => { const i = DCC_LAYOUT_ORDER.indexOf(k); return i === -1 ? 99 : i; };
  return [...new Set(keys)].sort((a, b) => idx(a) - idx(b) || a.localeCompare(b));
}
