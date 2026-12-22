export type UserRole = 'Administrator' | 'Admin' | 'Management' | 'Checker' | 'FD' | 'Security';

export const ALL_ROLES: UserRole[] = ['Administrator', 'Admin', 'Management', 'Checker', 'FD', 'Security'];

export interface AuthenticatedUser {
  id: string;
  user_id: string;
  full_name: string;
  role: UserRole;
  is_super_user: boolean;
  must_change_pin: boolean;
  is_active: boolean;
  last_login_at: string | null;
}

export const ROLE_LEVEL: Record<UserRole, number> = {
  Administrator: 1,
  Admin: 2,
  Management: 3,
  Checker: 4,
  FD: 5,
  Security: 6,
};

export const ROLE_DEFAULT_HOME: Record<UserRole, string> = {
  Administrator: '/admin',
  Admin: '/dashboard',
  Management: '/dashboard',
  Checker: '/scanner',
  FD: '/scanner',
  Security: '/dock',
};

// dock = Timeslot Loading Dock (kedatangan + foto evidence); dockPlan = planning & rekap dock (Admin)
// users = User Management (tambah/edit/hapus akun), khusus Administrator
// dcc = modul cycle count (lihat progress & heatmap); dccScan = hitung/scan lokasi; dccPlan = siklus, master lokasi, export detail
// moving = pindah lokasi per SN (lihat progress & report); movingScan = scan plan / moving manual; movingPlan = upload, ubah, tutup plan
export type AppModule = 'operational' | 'dashboard' | 'admin' | 'hioki' | 'profile' | 'dock' | 'dockPlan' | 'users' | 'dcc' | 'dccScan' | 'dccPlan' | 'moving' | 'movingScan' | 'movingPlan';

const MODULE_PERMISSIONS: Record<AppModule, UserRole[]> = {
  hioki: ['Administrator', 'Admin', 'Management', 'Checker', 'FD', 'Security'],
  profile: ['Administrator', 'Admin', 'Management', 'Checker', 'FD', 'Security'],
  dashboard: ['Administrator', 'Admin', 'Management', 'Checker', 'FD'],
  operational: ['Administrator', 'Admin', 'Checker', 'FD'],
  admin: ['Administrator', 'Admin'],
  dock: ['Administrator', 'Admin', 'Checker', 'FD', 'Security'],
  dockPlan: ['Administrator', 'Admin'],
  users: ['Administrator'],
  dcc: ['Administrator', 'Admin', 'Management', 'Checker', 'FD'],
  dccScan: ['Administrator', 'Admin', 'Checker', 'FD'],
  dccPlan: ['Administrator', 'Admin'],
  moving: ['Administrator', 'Admin', 'Management', 'Checker', 'FD'],
  movingScan: ['Administrator', 'Admin', 'Checker', 'FD'],
  movingPlan: ['Administrator', 'Admin'],
};

export function canAccessModule(role: UserRole, module: AppModule): boolean {
  return MODULE_PERMISSIONS[module].includes(role);
}

export function canAccessPath(role: UserRole, pathname: string): boolean {
  if (pathname === '/' || pathname.startsWith('/tools/hioki')) return true;
  if (pathname.startsWith('/profile')) return true;
  if (pathname.startsWith('/dashboard')) return canAccessModule(role, 'dashboard');
  if (pathname === '/admin/users' || pathname.startsWith('/admin/users/')) return canAccessModule(role, 'users');
  if (pathname.startsWith('/admin') || pathname.startsWith('/tools/order-email')) return canAccessModule(role, 'admin');
  if (pathname.startsWith('/dock/register')) return true;
  if (pathname.startsWith('/dock')) return canAccessModule(role, 'dock');
  if (pathname === '/dcc' || pathname.startsWith('/dcc/')) return canAccessModule(role, 'dcc');
  if (pathname === '/moving' || pathname.startsWith('/moving/')) return canAccessModule(role, 'moving');
  if (
    pathname.startsWith('/inbound') ||
    pathname.startsWith('/inventory') ||
    pathname.startsWith('/loading') ||
    pathname.startsWith('/scanner') ||
    pathname.startsWith('/tools/surat-jalan')
  ) {
    return canAccessModule(role, 'operational');
  }
  return false;
}

/**
 * Aturan pengelolaan akun di User Management (hanya Administrator):
 * - akun Super User hanya boleh diubah/dihapus oleh Super User lain
 * - tidak boleh mengubah role sendiri, menonaktifkan diri sendiri, atau menghapus akun sendiri
 */
export function canManageTargetUser(
  actor: AuthenticatedUser,
  target: { id?: string; user_id: string; role: UserRole; is_super_user?: boolean },
  options: { requestedNewRole?: UserRole; action?: 'update' | 'delete' } = {}
): { allowed: boolean; reason?: string } {
  const { requestedNewRole, action = 'update' } = options;

  if (!canAccessModule(actor.role, 'users')) {
    return { allowed: false, reason: 'Only Administrators can manage user accounts.' };
  }

  if (target.is_super_user && !actor.is_super_user) {
    return { allowed: false, reason: 'Super User accounts can only be modified by another Super User.' };
  }

  const isSelf =
    (target.id !== undefined && target.id === actor.id) ||
    actor.user_id.toLowerCase() === target.user_id.toLowerCase();

  if (isSelf && action === 'delete') {
    return { allowed: false, reason: 'You cannot delete your own account.' };
  }

  if (isSelf && requestedNewRole && requestedNewRole !== actor.role) {
    return { allowed: false, reason: 'You cannot modify your own assigned role.' };
  }

  return { allowed: true };
}
