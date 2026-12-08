'use client';
// Komponen kecil bersama untuk form monitoring (staging di tab Monitoring, pre-loading di tab Loading)

export function MonitorPhotoField({ label, saved, picked, onPick }: {
  label: string; saved?: string | null; picked: File | null; onPick: (f: File | null) => void;
}) {
  return (
    <div className="mb-3">
      <div className="flex items-center justify-between mb-1">
        <label className="text-xs font-bold text-gray-500">{label}</label>
        {saved && !picked && <span className="text-[10px] font-bold text-green-700">✅ Sudah ada</span>}
        {picked && <span className="text-[10px] font-bold text-blue-700">🆕 Siap disimpan</span>}
      </div>
      <div className="flex items-center gap-2">
        {saved && !picked && (
          <a href={saved} target="_blank" rel="noreferrer" className="shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={saved} alt={label} className="w-14 h-14 object-cover rounded-md border border-gray-200" />
          </a>
        )}
        <label className={`flex-1 min-h-12 flex items-center justify-center text-center text-xs font-semibold rounded-md border-2 border-dashed cursor-pointer px-2 ${
          picked ? 'border-blue-400 bg-blue-50 text-blue-800' : 'border-gray-300 text-gray-600'}`}>
          {picked ? `📷 ${picked.name}` : saved ? '📷 Ganti foto' : '📷 Ambil foto'}
          <input type="file" accept="image/*" capture="environment" className="hidden"
            onChange={e => onPick(e.target.files?.[0] || null)} />
        </label>
      </div>
    </div>
  );
}

export function StepBadge({ done }: { done: boolean }) {
  return (
    <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md ${done ? 'bg-green-100 text-green-900' : 'bg-gray-200 text-gray-600'}`}>
      {done ? 'LENGKAP' : 'BELUM'}
    </span>
  );
}
