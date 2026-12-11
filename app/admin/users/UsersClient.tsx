'use client';

import { PageContainer, PageHeader } from '@/components/ui/Page';
import { useToast } from '@/components/ui/Toast';
import UserManagementSection from '@/components/admin/UserManagementSection';

export default function UsersClient() {
  const { notify, toast } = useToast();
  return (
    <PageContainer>
      {toast}
      <PageHeader title="User Management" description="Add, edit, reset PIN, unlock and delete user accounts. Administrators only." />
      <UserManagementSection notify={notify} />
    </PageContainer>
  );
}
