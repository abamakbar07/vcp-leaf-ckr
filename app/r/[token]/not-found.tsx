import { Unlink } from 'lucide-react';

// Token salah, link sudah dicabut, atau data sudah dihapus: pesan yang sama (tidak membocorkan alasannya)
export default function ReportNotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-page p-6 text-ink">
      <div className="max-w-sm border-t-[3px] border-ink pt-4">
        <Unlink size={32} aria-hidden className="mb-3" />
        <h1 className="mb-1 text-title font-extrabold">Tautan tidak tersedia</h1>
        <p className="text-body text-mute">Tautan laporan ini tidak valid atau sudah dicabut. Minta tautan terbaru ke tim gudang.</p>
      </div>
    </main>
  );
}
