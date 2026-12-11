// Cek sesi + role di server sebelum UI client dirender (proxy.ts hanya cek keberadaan cookie)
import { RoleGuard } from '@/components/auth/RoleGuard';
import InboundClient from './InboundClient';

export default function InboundPage() {
  return (
    <RoleGuard module="operational">
      <InboundClient />
    </RoleGuard>
  );
}
