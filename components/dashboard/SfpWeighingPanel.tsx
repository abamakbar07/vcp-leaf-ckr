'use client';
// Dashboard > Outbound: daftar penimbangan box SFP (filter PO / tanggal timbang / status) + export format report outbound SFP
import { Section } from '@/components/dashboard/StatCard';
import type { ToastType } from '@/components/ui/Toast';
import SfpWeighingList from '@/components/scanner/SfpWeighingList';
import { SFP_TOLERANCE_PCT } from '@/config/sfpWeighing';

export default function SfpWeighingPanel({ notify }: { notify: (msg: string, type?: ToastType) => void }) {
  return (
    <Section title="Penimbangan box SFP"
      hint={<>Hasil timbang per box saat preparation (tab Monitoring di Scanner, WH SFP). Filter tanggal memakai tanggal order. OK kalau Actual Net Weight dalam toleransi
        ±{SFP_TOLERANCE_PCT}% dari Net Weight. Export mengikuti format report outbound SFP: 1 sheet per PO + ETA, lengkap dengan lokasi, aging fumigasi dan No. DN, plus sheet daftar foto evidence.</>}>
      <SfpWeighingList notify={notify} />
    </Section>
  );
}
