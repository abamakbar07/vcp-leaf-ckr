// Cek sesi + role di server sebelum UI client dirender (proxy.ts hanya cek keberadaan cookie)
import { RoleGuard } from '@/components/auth/RoleGuard';
import AdminClient from './AdminClient';

export default function AdminPage() {
  return (
    <RoleGuard module="admin">
      <AdminClient />
    </RoleGuard>
  );
}
