// Moving (pindah box antar lokasi per SN): cek sesi + role di server sebelum UI client dirender
import { RoleGuard } from '@/components/auth/RoleGuard';
import MovingClient from './MovingClient';

export default function MovingPage() {
  return (
    <RoleGuard module="moving">
      <MovingClient />
    </RoleGuard>
  );
}
