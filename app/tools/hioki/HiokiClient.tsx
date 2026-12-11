'use client';

import { useEffect, useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import UploadPanel from '@/components/tools/hioki/UploadPanel';
import CollectPanel from '@/components/tools/hioki/CollectPanel';
import { PageContainer, PageHeader } from '@/components/ui/Page';
import { SegmentedTabs } from '@/components/ui/Tabs';

const NAME_KEY = 'hioki_collector_name';

export default function HiokiToolPage() {
  const { notify, toast } = useToast();
  const [tab, setTab] = useState<'upload' | 'collect'>('upload');
  const [collector, setCollector] = useState('');

  useEffect(() => { setCollector(localStorage.getItem(NAME_KEY) || ''); }, []);
  const onName = (v: string) => { setCollector(v); localStorage.setItem(NAME_KEY, v.trim()); };

  return (
    <PageContainer>
      <PageHeader
        title="Hioki Data Tool"
        description="Upload hasil ekstrak (.luw) dari RF & collect ke desktop"
        actions={
          <div className="w-full sm:w-64">
            <label className="block text-xs font-bold text-gray-500 mb-1">👤 Nama collector</label>
            <input type="text" value={collector} onChange={e => onName(e.target.value)} placeholder="Ketik nama Anda..."
              className="w-full min-h-10 border-2 border-blue-400 rounded-md p-2 font-bold bg-white focus:outline-none focus:border-blue-600" />
          </div>
        }
      />
      {toast}

      <SegmentedTabs className="mb-4" ariaLabel="Mode Hioki" value={tab} onChange={setTab}
        items={[{ key: 'upload', label: '⬆️ UPLOAD' }, { key: 'collect', label: '📦 COLLECT' }]} />

      {/* Dua panel tetap di-mount agar pilihan folder / progress upload tidak hilang saat pindah tab */}
      <div className={tab === 'upload' ? '' : 'hidden'}><UploadPanel collector={collector} notify={notify} /></div>
      <div className={tab === 'collect' ? '' : 'hidden'}>{tab === 'collect' && <CollectPanel collector={collector} notify={notify} />}</div>
    </PageContainer>
  );
}