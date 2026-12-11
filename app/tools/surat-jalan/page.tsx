// Cek sesi + role di server sebelum UI client dirender (proxy.ts hanya cek keberadaan cookie)
import { RoleGuard } from '@/components/auth/RoleGuard';
import SuratJalanClient from './SuratJalanClient';

export default function SuratJalanPage() {
  return (
    <RoleGuard module="operational">
      <SuratJalanClient />
    </RoleGuard>
  );
}
