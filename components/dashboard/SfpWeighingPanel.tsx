'use client';
// Dashboard > Outbound: daftar penimbangan box SFP (filter PO / tanggal timbang / status) + export format report outbound SFP
import type { ToastType } from '@/components/ui/Toast';
import SfpWeighingList from '@/components/scanner/SfpWeighingList';
import { SFP_TOLERANCE_PCT } from '@/config/sfpWeighing';

export default function SfpWeighingPanel({ notify }: { notify: (msg: string, type?: ToastType) => void }) {
  return (
    <section className="bg-white rounded-lg border border-gray-200 shadow-sm p-4 mb-4">
      <h2 className="font-bold text-gray-900 mb-0.5">⚖️ Penimbangan Box SFP</h2>
      <p className="text-xs text-gray-500 mb-3">
        Hasil timbang per box saat preparation (filter tanggal = tanggal order) (tab Monitoring scanner, WH SFP). Status OK kalau Actual Net Weight dalam toleransi
        ±{SFP_TOLERANCE_PCT}% dari Net Weight. Export mengikuti format report outbound SFP (1 sheet per PO + ETA, lengkap dengan lokasi & aging fumigasi, No. DN otomatis dari email order) plus sheet daftar foto evidence.
      </p>
      <SfpWeighingList notify={notify} />
    </section>
  );
}
