// Cek sesi + role di server sebelum UI client dirender (proxy.ts hanya cek keberadaan cookie)
import { RoleGuard } from '@/components/auth/RoleGuard';
import UsersClient from './UsersClient';

export default function UsersPage() {
  return (
    <RoleGuard module="users">
      <UsersClient />
    </RoleGuard>
  );
}
