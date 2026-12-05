'use client';
// Navigasi aplikasi (satu-satunya). Dirender sekali oleh AppShell di root layout.
// - mode "full"   : bar desktop (lg+) dengan menu Tools & user; di bawah lg cukup tombol ☰ -> drawer
// - mode "compact": bar tipis untuk layar RF (/scanner); semua menu lewat drawer, logo tidak bisa diklik
//                   supaya tidak keluar dari halaman scan karena salah sentuh
// Daftar menu & hak tampil: lib/navigation.ts (memakai canAccessModule dari lib/auth/rbac.ts).
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ChevronDown, LogIn, LogOut, Menu, Moon, UserRound, Wrench, X } from 'lucide-react';
import type { AuthenticatedUser } from '@/lib/auth/rbac';
import {
  NAV_GROUP_LABEL, NAV_GROUP_ORDER, isNavActive, visibleNavItems, type NavItem,
} from '@/lib/navigation';
import { ThemeToggle } from '@/components/ThemeToggle';

type Mode = 'full' | 'compact';

/** Tutup popover saat klik di luar atau tekan Esc */
function useDismiss(open: boolean, close: () => void, ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close, ref]);
}

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('') || '?';

function Avatar({ user, size = 'h-8 w-8 text-xs' }: { user: AuthenticatedUser; size?: string }) {
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-full bg-slate-900 font-bold text-white ${size}`} aria-hidden>
      {initials(user.full_name)}
    </span>
  );
}

function Brand({ asLink, subtitle }: { asLink: boolean; subtitle: string }) {
  const inner = (
    <>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-[11px] font-bold text-white">VCP</span>
      <span className="min-w-0 leading-tight">
        <span className="block truncate text-sm font-bold tracking-tight text-slate-900">ASSA LOGISTICS</span>
        <span className="block truncate text-[10px] font-medium text-slate-500">{subtitle}</span>
      </span>
    </>
  );
  return asLink
    ? <Link href="/" className="flex min-w-0 items-center gap-2.5" aria-label="ASSA VCP home">{inner}</Link>
    : <div className="flex min-w-0 items-center gap-2.5">{inner}</div>;
}

/** Popover kecil di bar desktop (Tools, menu user) */
function Popover({ label, open, onToggle, onClose, active, align = 'left', buttonClass, children }: {
  label: ReactNode; open: boolean; onToggle: () => void; onClose: () => void; active?: boolean;
  align?: 'left' | 'right'; buttonClass?: string; children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, onClose, ref);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={onToggle}
        className={buttonClass ?? `flex items-center gap-1 rounded-md px-3 py-2 text-[13px] font-medium transition ${
          active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
        }`}
      >
        {label}
        <ChevronDown size={14} aria-hidden className={`transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div role="menu" className={`absolute top-full z-50 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg ${align === 'right' ? 'right-0' : 'left-0'}`}>
          {children}
        </div>
      )}
    </div>
  );
}

function MenuLink({ item, active, onNavigate, large }: { item: NavItem; active: boolean; onNavigate: () => void; large?: boolean }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-3 rounded-lg px-3 font-medium transition ${large ? 'min-h-11 text-sm' : 'min-h-10 text-[13px]'} ${
        active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
      }`}
    >
      <Icon size={18} aria-hidden className="shrink-0" />
      {item.label}
    </Link>
  );
}

export function AppNav({ mode = 'full', title }: { mode?: Mode; title?: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [loading, setLoading] = useState(true);
  // Menu yang terbuka dicatat beserta pathname-nya: pindah halaman otomatis menutup menu
  const [openMenu, setOpenMenu] = useState<{ id: 'drawer' | 'tools' | 'user'; at: string } | null>(null);
  const isOpen = (id: 'drawer' | 'tools' | 'user') => openMenu?.id === id && openMenu.at === pathname;
  const toggle = (id: 'drawer' | 'tools' | 'user') => setOpenMenu(isOpen(id) ? null : { id, at: pathname });
  const close = useCallback(() => setOpenMenu(null), []);

  useEffect(() => {
    fetch('/api/auth/session', { cache: 'no-store' })
      .then(res => res.json())
      .then(data => setUser(data.user ?? null))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, [pathname]);

  const drawerOpen = isOpen('drawer');

  // Drawer: kunci scroll halaman & Esc untuk menutup
  useEffect(() => {
    if (!drawerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [drawerOpen, close]);

  async function handleLogout() {
    close();
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    router.push('/login');
    router.refresh();
  }

  const items = visibleNavItems(user);
  const barItems = items.filter(i => i.group !== 'tools' && !i.drawerOnly);
  const toolItems = items.filter(i => i.group === 'tools');
  const toolsActive = toolItems.some(i => isNavActive(pathname, i.href));
  const compact = mode === 'compact';

  const userSummary = user && (
    <div className="flex items-center gap-3 px-2 py-2">
      <Avatar user={user} size="h-10 w-10 text-sm" />
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-slate-900">{user.full_name}</p>
        <p className="truncate text-xs text-slate-500">
          {user.user_id} · <span className="font-semibold text-slate-700">{user.role}</span>
        </p>
      </div>
    </div>
  );

  return (
    <>
      <header
        id="app-header"
        data-mode={mode}
        className={`relative z-40 border-b border-slate-200 bg-white/95 backdrop-blur print:hidden ${compact ? '' : 'lg:sticky lg:top-0'}`}
      >
        <div className={`mx-auto flex max-w-7xl items-center gap-3 px-3 sm:px-4 ${compact ? 'h-12' : 'h-14'}`}>
          {compact ? (
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-900 text-[10px] font-bold text-white">VCP</span>
              <span className="truncate text-sm font-bold text-slate-900">{title}</span>
            </div>
          ) : (
            <Brand asLink subtitle="Warehouse Operations Suite" />
          )}

          {!compact && (
            <nav aria-label="Main" className="ml-4 hidden items-center gap-0.5 lg:flex">
              {barItems.map(item => {
                const active = isNavActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={`whitespace-nowrap rounded-md px-3 py-2 text-[13px] font-medium transition ${
                      active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
              {toolItems.length > 0 && (
                <Popover
                  label={<><Wrench size={14} aria-hidden /> Tools</>}
                  open={isOpen('tools')} onToggle={() => toggle('tools')} onClose={close} active={toolsActive}
                >
                  {toolItems.map(item => (
                    <MenuLink key={item.href} item={item} active={isNavActive(pathname, item.href)} onNavigate={close} />
                  ))}
                </Popover>
              )}
            </nav>
          )}

          <div className="ml-auto flex items-center gap-2">
            {!compact && !loading && (
              <div className="hidden lg:block">
                {user ? (
                  <Popover
                    align="right"
                    open={isOpen('user')} onToggle={() => toggle('user')} onClose={close}
                    buttonClass="flex items-center gap-2 rounded-full border border-slate-200 bg-white py-1 pl-1 pr-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-100"
                    label={<><Avatar user={user} /><span className="hidden max-w-40 truncate xl:inline">{user.full_name}</span></>}
                  >
                    {userSummary}
                    <div className="my-1 border-t border-slate-100" />
                    <Link href="/profile" onClick={close} className="flex min-h-10 items-center gap-3 rounded-lg px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-100">
                      <UserRound size={18} aria-hidden /> Profile &amp; PIN
                    </Link>
                    <div className="px-2 py-2"><ThemeToggle /></div>
                    <button type="button" onClick={handleLogout} className="flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-[13px] font-semibold text-red-700 hover:bg-red-50">
                      <LogOut size={18} aria-hidden /> Logout
                    </button>
                  </Popover>
                ) : (
                  <div className="flex items-center gap-2">
                    <Popover
                      align="right"
                      open={isOpen('user')} onToggle={() => toggle('user')} onClose={close}
                      buttonClass="flex min-h-9 items-center gap-1 rounded-md px-2 text-slate-600 hover:bg-slate-100"
                      label={<><Moon size={16} aria-hidden /><span className="sr-only">Display</span></>}
                    >
                      <div className="p-1"><ThemeToggle /></div>
                    </Popover>
                    <Link href="/login" className="flex min-h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-4 text-[13px] font-semibold text-white hover:bg-slate-800">
                      <LogIn size={16} aria-hidden /> Sign In
                    </Link>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => toggle('drawer')}
              aria-expanded={drawerOpen}
              aria-controls="app-drawer"
              className={`flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 ${compact ? '' : 'lg:hidden'}`}
            >
              {user ? <Avatar user={user} size="h-6 w-6 text-[10px]" /> : null}
              <Menu size={18} aria-hidden />
              <span className="sr-only sm:not-sr-only">Menu</span>
            </button>
          </div>
        </div>
      </header>

      {drawerOpen && (
        <div className="fixed inset-0 z-[950] print:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu" id="app-drawer">
          <div className="absolute inset-0 bg-black/50" onClick={close} aria-hidden />
          <div className="absolute inset-y-0 right-0 flex w-[min(20rem,88vw)] flex-col bg-white shadow-2xl">
            <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-3">
              <Brand asLink={false} subtitle="Warehouse Operations Suite" />
              <button type="button" onClick={close} autoFocus aria-label="Close menu" className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100">
                <X size={20} aria-hidden />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain px-3 py-3">
              {user && (
                <div className="mb-3 rounded-xl border border-slate-200 bg-slate-50 p-1">
                  {userSummary}
                  <Link href="/profile" onClick={close} className="flex min-h-10 items-center gap-3 rounded-lg px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-100">
                    <UserRound size={18} aria-hidden /> Profile &amp; PIN
                  </Link>
                </div>
              )}

              <nav aria-label="Main">
                {NAV_GROUP_ORDER.map(group => {
                  const groupItems = items.filter(i => i.group === group);
                  if (groupItems.length === 0) return null;
                  return (
                    <div key={group} className="mb-3">
                      <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">{NAV_GROUP_LABEL[group]}</p>
                      <div className="space-y-0.5">
                        {groupItems.map(item => (
                          <MenuLink key={item.href} item={item} active={isNavActive(pathname, item.href)} onNavigate={close} large />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </nav>
            </div>

            <div className="shrink-0 space-y-2 border-t border-slate-200 p-3">
              <ThemeToggle />
              {user ? (
                <button type="button" onClick={handleLogout} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 text-sm font-semibold text-red-700 hover:bg-red-100">
                  <LogOut size={18} aria-hidden /> Logout
                </button>
              ) : !loading ? (
                <Link href="/login" onClick={close} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-slate-900 text-sm font-semibold text-white hover:bg-slate-800">
                  <LogIn size={18} aria-hidden /> Sign In
                </Link>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
