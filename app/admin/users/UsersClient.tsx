'use client';

import { PageContainer, PageHeader } from '@/components/ui/Page';
import { useToast } from '@/components/ui/Toast';
import UserManagementSection from '@/components/admin/UserManagementSection';

export default function UsersClient() {
  const { notify, toast } = useToast();
  return (
    <PageContainer>
      {toast}
      <PageHeader title="Kelola Pengguna" description="Tambah, ubah, reset PIN, buka kunci, dan hapus akun. Khusus Administrator." />
      <UserManagementSection notify={notify} />
    </PageContainer>
  );
}
