// Cek sesi + role di server sebelum UI client dirender (proxy.ts hanya cek keberadaan cookie)
import { RoleGuard } from '@/components/auth/RoleGuard';
import ScannerClient from './ScannerClient';

export default function ScannerPage() {
  return (
    <RoleGuard module="operational">
      <ScannerClient />
    </RoleGuard>
  );
}
