// Cek sesi + role di server sebelum UI client dirender (proxy.ts hanya cek keberadaan cookie)
import { RoleGuard } from '@/components/auth/RoleGuard';
import ProfileClient from './ProfileClient';

export default function ProfilePage() {
  return (
    <RoleGuard module="profile">
      <ProfileClient />
    </RoleGuard>
  );
}
