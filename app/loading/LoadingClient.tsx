/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useState } from 'react';
import { api } from '@/lib/apiClient';
import { findOrdersByPo } from '@/lib/orders';
import GenerateReportButton from '@/components/reports/GenerateReportButton';
import { PageContainer, PageHeader } from '@/components/ui/Page';
import { BTN_PRIMARY, FIELD } from '@/components/ui/styles';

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
      <PageHeader title="Validasi Loading Outbound" description="Cek & batalkan scan loading per PO, lalu generate report per RIT." />
      
      {/* Feedback Banner */}
      {feedback.message && (
        <div className={`p-3 mb-4 rounded-lg font-semibold ${feedback.type === 'error' ? 'bg-red-100 text-red-700' : feedback.type === 'warning' ? 'bg-yellow-100 text-yellow-700' : 'bg-green-100 text-green-700'}`}>
          {feedback.message}
        </div>
      )}

      {/* PO Selector */}
      <div className="flex gap-2 mb-4 bg-white rounded-lg border border-gray-200 shadow-sm p-3">
        <input
          type="text"
          placeholder="Masukkan Nomor PO"
          className={`${FIELD} flex-1`}
          value={activePO}
          onChange={(e) => { setActivePO(e.target.value); setRits([]); }}
          onKeyDown={(e) => e.key === 'Enter' && fetchLoadedItems(activePO)}
        />
        <button onClick={() => fetchLoadedItems(activePO)} className={`${BTN_PRIMARY} shrink-0`}>
          Load Data
        </button>
      </div>

      {/* Log Table with Undo Action */}
      <div className="bg-white rounded-lg border border-gray-200 shadow-sm overflow-x-auto mb-4">
        <table className="w-full min-w-[22rem] text-left">
          <thead className="bg-slate-100 border-b">
            <tr>
              <th className="p-3">LOT Code</th>
              <th className="p-3">Serial Number</th>
              <th className="p-3 text-center">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr><td colSpan={3} className="p-4 text-center">Loading data...</td></tr>
            ) : loadedItems.length === 0 ? (
              <tr><td colSpan={3} className="p-4 text-center text-slate-500">Belum ada item yang di-load.</td></tr>
            ) : (
              loadedItems.map((item) => (
                <tr key={item.id} className="border-b">
                  <td className="p-3 font-semibold">{item.lot_code}</td>
                  <td className="p-3 font-mono">...{item.serial_number.slice(-8)}</td>
                  <td className="p-3 text-center">
                    <button 
                      onClick={() => handleUndoLoad(item.id, item.serial_number)}
                      className="min-h-10 bg-red-600 hover:bg-red-700 text-white px-3 rounded-lg text-xs font-bold transition-colors"
                    >
                      Hapus Scan
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Generate Report (per RIT) */}
      {activePO && rits.length === 0 && !isLoading && (
        <p className="text-sm text-slate-500">Tekan &quot;Load Data&quot; untuk menampilkan tombol Generate Report per RIT.</p>
      )}
      <div className="space-y-3">
        {rits.map(rit => (
          <div key={rit} className="bg-white rounded-lg border border-gray-200 shadow-sm p-3">
            <div className="text-sm font-bold text-slate-700 mb-2">PO {activePO} · RIT {rit}</div>
            <GenerateReportButton
              target={{ scope: 'order', po_number: activePO, arrival_time: rit }}
              notify={notify}
              onGenerated={() => markDispatched(rit)}
            />
          </div>
        ))}
      </div>
    </PageContainer>
  );
}