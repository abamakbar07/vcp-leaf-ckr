// Tool khusus Administrator / Admin: rekap email planning inbound customer (Order Material HMS & Order Clove)
// lalu simpan ke Plan Loading Dock + dokumen Inbound. Pembacaan email 100% di browser (components/tools/inboundPlan).
import { PageContainer, PageHeader } from '@/components/ui/Page';
import { RoleGuard } from '@/components/auth/RoleGuard';
import InboundPlanTool from '@/components/tools/inboundPlan/InboundPlanTool';

export const metadata = { title: 'Planning Inbound | ASSA VCP' };

export default function InboundPlanPage() {
  return (
    <RoleGuard module="admin">
      <PageContainer>
        <PageHeader
          title="Planning Inbound"
          description="Rekap planning kedatangan dari email customer (Order Material & Order Clove). Simpan langsung ke Plan Loading Dock dan dokumen Inbound, atau unduh Excel template."
        />
        <InboundPlanTool />
      </PageContainer>
    </RoleGuard>
  );
}
