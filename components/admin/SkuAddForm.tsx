'use client';
// Tambah SKU satu per satu tanpa file. SKU yang sudah terdaftar ditolak (tidak ditimpa); mengubahnya lewat tabel Daftar SKU.
import { useRef, useState } from 'react';
import { ArrowLeft, Plus } from 'lucide-react';
import { addSku, cleanLotCode, DEFAULT_STD_NET, LOT_CODE_RE, normalizeMaterialType, type SkuMasterRow } from '@/lib/sku';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import { Notice } from './ui';

const NEW_TYPE = '__baru__';

export default function SkuAddForm({ current, knownTypes, hasTypeColumn, onSaved, wanted, onBackToOrder }: {
  current: Map<string, SkuMasterRow>;
  knownTypes: string[];
  hasTypeColumn: boolean;
  onSaved: () => void;
  /** SKU dari Import Order yang belum terdaftar */
  wanted: string[];
  onBackToOrder: () => void;
}) {
  const [lot, setLot] = useState('');
  const [std, setStd] = useState(String(DEFAULT_STD_NET));
  const [type, setType] = useState('');
  const [newType, setNewType] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const lotRef = useRef<HTMLInputElement>(null);

  const code = cleanLotCode(lot);
  const exists = current.get(code);
  // Kode yang ada sekarang selalu 2 huruf + 4 angka. Bentuk lain tetap boleh, tapi diingatkan (SKU tidak bisa dihapus dari aplikasi)
  const unusual = code.length >= 6 && !/^[A-Z]{2}\d{4}$/.test(code);
  const todo = wanted.filter(w => !current.has(w) && !added.includes(w));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const weight = Number(std);
    const materialType = normalizeMaterialType(type === NEW_TYPE ? newType : type);
    if (!LOT_CODE_RE.test(code)) return setError('Kode SKU hanya huruf, angka, titik, garis, atau garis miring (2-20 karakter).');
    if (exists) return setError(`SKU ${code} sudah terdaftar. Ubah lewat tabel Daftar SKU di bawah.`);
    if (!(weight > 0 && weight < 10000)) return setError('Berat standar harus lebih dari 0 dan di bawah 10.000 kg.');
    if (hasTypeColumn && !materialType) return setError('Pilih material type.');
    setSaving(true); setError(null);
    try {
      await addSku({ lot_code: code, std_net_weight_kg: weight, ...(hasTypeColumn ? { material_type: materialType } : {}) });
      setAdded(a => [...a, code]);
      // Semua isian dikosongkan: berat / type SKU sebelumnya tidak boleh terbawa tanpa sadar (berat dipakai menghitung CT)
      setLot(''); setStd(String(DEFAULT_STD_NET)); setType(''); setNewType('');
      onSaved();
      lotRef.current?.focus();
    } catch (err) { setError(err instanceof Error ? err.message : 'Gagal menyimpan SKU.'); }
    finally { setSaving(false); }
  };

  return (
    <form onSubmit={submit} noValidate aria-label="Tambah SKU">
      <h3 className="mb-2 text-body font-extrabold text-ink">Tambah SKU</h3>
      {wanted.length > 0 && (
        <Notice tone={todo.length ? 'warning' : 'success'} className="mb-3">
          {todo.length > 0 ? <>
            <strong>{todo.length} SKU dari Import Order belum terdaftar.</strong> Pilih satu, isi berat dan type, lalu Tambah SKU.
            <div className="mt-2 flex max-h-40 flex-wrap gap-2 overflow-auto">
              {todo.map(w => (
                <button key={w} type="button" onClick={() => { setLot(w); setError(null); lotRef.current?.focus(); }} className={BTN_SECONDARY}>{w}</button>
              ))}
            </div>
          </> : <strong>Semua SKU dari file order sudah terdaftar.</strong>}
          <button type="button" onClick={onBackToOrder} className={`${todo.length ? BTN_SECONDARY : BTN_PRIMARY} mt-2`}><ArrowLeft size={16} aria-hidden /> Kembali ke Import Order</button>
        </Notice>
      )}
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_8rem_1fr_auto]">
        <div>
          <label className={FIELD_LABEL} htmlFor="sku-new-lot">Kode SKU / LOT</label>
          <input id="sku-new-lot" ref={lotRef} value={lot} onChange={e => { setLot(e.target.value); setError(null); }} maxLength={24} placeholder="mis. LB2370"
            autoComplete="off" autoCapitalize="characters" spellCheck={false} className={`${FIELD} uppercase placeholder:normal-case`} />
        </div>
        <div>
          <label className={FIELD_LABEL} htmlFor="sku-new-std">Berat std (kg/CT)</label>
          <input id="sku-new-std" type="number" inputMode="decimal" step="any" min="0" value={std} onChange={e => { setStd(e.target.value); setError(null); }} className={FIELD} />
        </div>
        {hasTypeColumn && (
          <div>
            <label className={FIELD_LABEL} htmlFor="sku-new-type">Material type</label>
            <select id="sku-new-type" value={type} onChange={e => { setType(e.target.value); setError(null); }} className={FIELD}>
              <option value="">Pilih type</option>
              {knownTypes.map(t => <option key={t} value={t}>{t}</option>)}
              <option value={NEW_TYPE}>Type baru...</option>
            </select>
          </div>
        )}
        <button type="submit" disabled={saving} className={`${BTN_PRIMARY} px-5`}><Plus size={18} aria-hidden /> {saving ? 'Menyimpan...' : 'Tambah SKU'}</button>
      </div>
      {hasTypeColumn && type === NEW_TYPE && (
        <div className="mt-3 sm:max-w-xs">
          <label className={FIELD_LABEL} htmlFor="sku-new-type-name">Nama type baru</label>
          <input id="sku-new-type-name" value={newType} onChange={e => { setNewType(e.target.value); setError(null); }} maxLength={40} autoComplete="off" className={`${FIELD} uppercase`} />
        </div>
      )}
      <div aria-live="polite">
        {error ? <Notice tone="error" className="mt-3"><strong>{error}</strong></Notice>
          : exists ? <Notice tone="warning" className="mt-3"><strong>{code} sudah terdaftar</strong>: {exists.std_net_weight_kg} kg{exists.material_type ? `, ${exists.material_type}` : ''}. Ubah lewat tabel Daftar SKU di bawah.</Notice>
          : unusual ? <Notice tone="warning" className="mt-3">Biasanya kode SKU 2 huruf + 4 angka. Pastikan <strong>{code}</strong> sudah benar.</Notice>
          : added.length > 0 && <Notice tone="success" className="mt-3"><strong>Tersimpan: {added.join(', ')}.</strong> Bisa langsung isi SKU berikutnya.</Notice>}
      </div>
    </form>
  );
}
