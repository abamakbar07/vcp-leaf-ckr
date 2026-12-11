// Cek sesi + role di server sebelum UI client dirender (proxy.ts hanya cek keberadaan cookie)
import { RoleGuard } from '@/components/auth/RoleGuard';
import DockClient from './DockClient';

export default function DockPage() {
  return (
    <RoleGuard module="dock">
      <DockClient />
    </RoleGuard>
  );
}
