// Cek sesi + role di server sebelum UI client dirender (proxy.ts hanya cek keberadaan cookie)
import { RoleGuard } from '@/components/auth/RoleGuard';
import InventoryClient from './InventoryClient';

export default function InventoryPage() {
  return (
    <RoleGuard module="operational">
      <InventoryClient />
    </RoleGuard>
  );
}
