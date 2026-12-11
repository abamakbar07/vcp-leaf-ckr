// Cek sesi + role di server sebelum UI client dirender (proxy.ts hanya cek keberadaan cookie)
import { RoleGuard } from '@/components/auth/RoleGuard';
import LoadingClient from './LoadingClient';

export default function LoadingPage() {
  return (
    <RoleGuard module="operational">
      <LoadingClient />
    </RoleGuard>
  );
}
