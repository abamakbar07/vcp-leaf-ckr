// Cek sesi + role di server sebelum UI client dirender (proxy.ts hanya cek keberadaan cookie)
import { RoleGuard } from '@/components/auth/RoleGuard';
import HiokiClient from './HiokiClient';

export default function HiokiToolPage() {
  return (
    <RoleGuard module="hioki">
      <HiokiClient />
    </RoleGuard>
  );
}
