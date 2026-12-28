/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useState } from 'react';
import { api } from '@/lib/apiClient';
import { findOrdersByPo } from '@/lib/orders';
import GenerateReportButton from '@/components/reports/GenerateReportButton';
import { PageContainer, PageHeader } from '@/components/ui/Page';
import { plainText, Notice, type StatusTone } from '@/components/ui/status';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD_LG, SECTION_TITLE } from '@/components/ui/styles';

export default function LoadingValidation() {
  const [activePO, setActivePO] = useState('');
  const [loadedItems, setLoadedItems] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [feedback, setFeedback] = useState({ message: '', type: '' });
  const [rits, setRits] = useState<string[]>([]); // RIT (arrival_time) milik PO aktif
  const notify = (message: string, type: string) => setFeedback({ message, type });

  // 1. Fetch Loaded Items (Realtime or Poll)
  const fetchLoadedItems = async (po: string) => {
    setIsLoading(true);
    try {
      const [{ logs }, ords] = await Promise.all([
        api<{ logs: any[] }>(`/api/scanner/loading?${new URLSearchParams({ loadedPo: po })}`),
        findOrdersByPo(po),
      ]);
      setLoadedItems(logs);
      setRits(Array.from(new Set(ords.map((o: any) => o.arrival_time).filter(Boolean) as string[])).sort());
    } catch (err: any) {
      setFeedback({ message: `❌ Error: ${err.message}`, type: 'error' });
    } finally { setIsLoading(false); }
  };

  // 2. Undo Loading Scan Feature
  const handleUndoLoad = async (logId: number, serialNumber: string) => {
    if (!confirm(`Batalkan loading untuk SN [${serialNumber}]?`)) return;
    
    // Revert the 'is_loaded' flag instead of deleting the row, 
    // keeping the item in the Picking phase.
    try {
      await api('/api/scanner/loading', { method: 'POST', json: { action: 'unload', id: logId } });
      setFeedback({ message: `✅ Loading dibatalkan untuk SN ${serialNumber.slice(-8)}`, type: 'success' });
      setLoadedItems((prev) => prev.filter((item) => item.id !== logId));
    } catch (err: any) {
      setFeedback({ message: `❌ Error: ${err.message}`, type: 'error' });
    }
  };

  // 3. Report evidence publik per PO + RIT (link /r/<token>, dibuat lewat /api/reports/share)
  const markDispatched = async (rit: string) => {
    await api('/api/scanner/loading', { method: 'POST', json: { action: 'dispatched', po: activePO, rit } })
      .catch((err: Error) => setFeedback({ message: `⚠️ Report dibuat, tapi status DISPATCHED gagal disimpan: ${err.message}`, type: 'warning' }));
  };

  return (
    // Halaman lama: alur utama loading sekarang di /scanner tab "3. LOADING". Route tetap ada sebagai cadangan.
    <PageContainer width="narrow">
      <PageHeader title="Validasi Loading Outbound" description="Cek & batalkan scan loading per PO, lalu buat laporan per RIT." />
      
      {feedback.message && (
        <Notice tone={(feedback.type || 'success') as StatusTone} className="mb-4">{plainText(feedback.message)}</Notice>
      )}

      {/* PO Selector */}
      <div className="mb-8 flex gap-2">
        <input
          type="text"
          aria-label="Nomor PO"
          placeholder="Nomor PO"
          className={`${FIELD_LG} min-w-0 flex-1 text-body`}
          value={activePO}
          onChange={(e) => { setActivePO(e.target.value); setRits([]); }}
          onKeyDown={(e) => e.key === 'Enter' && fetchLoadedItems(activePO)}
        />
        <button type="button" onClick={() => fetchLoadedItems(activePO)} className={`${BTN_PRIMARY} min-h-12 shrink-0 px-5`}>
          Tampilkan
        </button>
      </div>

      {/* Log Table with Undo Action */}
      <section className="mb-8">
        <h2 className={SECTION_TITLE}>Box sudah di-load</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-note">
            <thead className="border-b border-line bg-soft">
              <tr>
                <th className="p-2">LOT</th>
                <th className="p-2">Serial Number</th>
                <th className="p-2 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr><td colSpan={3} className="p-4 text-center text-mute">Memuat data...</td></tr>
              ) : loadedItems.length === 0 ? (
                <tr><td colSpan={3} className="p-4 text-center text-mute">Belum ada item yang di-load.</td></tr>
              ) : (
                loadedItems.map((item) => (
                  <tr key={item.id} className="border-b border-line">
                    <td className="p-2 text-body font-bold">{item.lot_code}</td>
                    <td className="p-2 font-mono text-body">...{item.serial_number.slice(-8)}</td>
                    <td className="p-2 text-right">
                      <button type="button" onClick={() => handleUndoLoad(item.id, item.serial_number)} className={`${BTN_SECONDARY} whitespace-nowrap`}>
                        Hapus scan
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Laporan per RIT */}
      {activePO && rits.length === 0 && !isLoading && (
        <p className="text-note text-mute">Tekan &quot;Tampilkan&quot; untuk membuat laporan per RIT.</p>
      )}
      {rits.map(rit => (
        <section key={rit} className="mb-6">
          <h2 className={`${SECTION_TITLE} mb-3`}>PO {activePO} · RIT {rit}</h2>
          <GenerateReportButton
            target={{ scope: 'order', po_number: activePO, arrival_time: rit }}
            notify={notify}
            onGenerated={() => markDispatched(rit)}
          />
        </section>
      ))}
    </PageContainer>
  );
}
