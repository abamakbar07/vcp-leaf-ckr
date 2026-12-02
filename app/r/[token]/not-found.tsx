// Token salah, link sudah dicabut, atau data sudah dihapus: pesan yang sama (tidak membocorkan alasannya)
export default function ReportNotFound() {
  return (
    <main className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
      <div className="max-w-sm text-center bg-white rounded-xl border border-gray-200 shadow-sm p-6">
        <div className="text-4xl mb-2">🔗</div>
        <h1 className="font-extrabold text-lg text-gray-900 mb-1">Link tidak tersedia</h1>
        <p className="text-sm text-gray-600">Link report ini tidak valid atau sudah dicabut. Minta link terbaru ke tim gudang.</p>
      </div>
    </main>
  );
}
