// Tool khusus Administrator / Admin: rekap email order Leaf (HMS & PMID) dan unduh Excel format Import Order.
// Pembacaan email 100% di browser (components/tools/orderEmail); halaman ini hanya membungkusnya dengan cek hak akses.
import { PageContainer, PageHeader } from '@/components/ui/Page';
import { RoleGuard } from '@/components/auth/RoleGuard';
import OrderEmailTool from '@/components/tools/orderEmail/OrderEmailTool';

export const metadata = { title: 'Order Email | ASSA VCP' };

export default function OrderEmailPage() {
  return (
    <RoleGuard module="admin">
      <PageContainer>
        <PageHeader
          title="Order Email"
          description="Rekap order Leaf (HMS & PMID) dari email customer: versi terbaru, revisi, status DN. Unduh Excel format Import Order untuk diupload di Admin Panel."
        />
        <OrderEmailTool />
      </PageContainer>
    </RoleGuard>
  );
}
