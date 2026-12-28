'use client';

import { useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import UploadPanel from '@/components/tools/hioki/UploadPanel';
import CollectPanel from '@/components/tools/hioki/CollectPanel';
import { PageContainer, PageHeader } from '@/components/ui/Page';
import { SegmentedTabs } from '@/components/ui/Tabs';

export default function HiokiToolPage() {
  const { notify, toast } = useToast();
  const [tab, setTab] = useState<'upload' | 'collect'>('upload');

  return (
    <PageContainer>
      <PageHeader
        title="Hioki Data"
        description="Upload file .luw dari RF, lalu collect ke komputer. Nama pengupload dan collector dicatat dari akun yang login."
      />
      {toast}

      <SegmentedTabs className="mb-4" ariaLabel="Mode Hioki" value={tab} onChange={setTab}
        items={[{ key: 'upload', label: 'Upload' }, { key: 'collect', label: 'Collect' }]} />

      {/* Dua panel tetap di-mount agar pilihan folder / progress upload tidak hilang saat pindah tab */}
      <div className={tab === 'upload' ? '' : 'hidden'}><UploadPanel notify={notify} /></div>
      <div className={tab === 'collect' ? '' : 'hidden'}>{tab === 'collect' && <CollectPanel notify={notify} />}</div>
    </PageContainer>
  );
}