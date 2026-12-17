// DCC (daily cycle count): cek sesi + role di server sebelum UI client dirender
import { RoleGuard } from '@/components/auth/RoleGuard';
import DccClient from './DccClient';

export default function DccPage() {
  return (
    <RoleGuard module="dcc">
      <DccClient />
    </RoleGuard>
  );
}
