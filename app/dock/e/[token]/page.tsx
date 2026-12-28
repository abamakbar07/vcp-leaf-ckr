// Link evidence untuk DRIVER / KERANI (publik, tanpa login): /dock/e/<token>
// Token dibuat security dari panel detail kedatangan (tombol "Buat link + QR untuk driver").
import { Suspense } from 'react';
import type { Metadata } from 'next';
import DriverEvidence from '@/components/dock/DriverEvidence';

export const metadata: Metadata = {
  title: 'Foto Evidence Armada',
  robots: { index: false, follow: false },
};

async function WithToken({ params }: { params: PageProps<'/dock/e/[token]'>['params'] }) {
  const { token } = await params;
  return <DriverEvidence token={token} />;
}

export default function DriverEvidencePage({ params }: PageProps<'/dock/e/[token]'>) {
  return (
    <Suspense fallback={<main className="min-h-screen bg-page p-10 text-center text-body text-mute">Memuat...</main>}>
      <WithToken params={params} />
    </Suspense>
  );
}
