// Cek sesi + role di server sebelum UI client dirender (proxy.ts hanya cek keberadaan cookie)
import { RoleGuard } from '@/components/auth/RoleGuard';
import DashboardClient from './DashboardClient';

export default function DashboardPage() {
  return (
    <RoleGuard module="dashboard">
      <DashboardClient />
    </RoleGuard>
  );
}
