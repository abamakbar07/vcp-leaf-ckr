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
    <span className={`flex shrink-0 items-center justify-center bg-ink font-bold text-page ${size}`} aria-hidden>
      {initials(user.full_name)}
    </span>
  );
}

function Brand({ asLink, subtitle }: { asLink: boolean; subtitle: string }) {
  const inner = (
    <>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center bg-ink text-xs font-extrabold text-page">VCP</span>
      <span className="min-w-0 leading-tight">
        <span className="block truncate text-body font-extrabold leading-tight text-ink">ASSA LOGISTICS</span>
        <span className="block truncate text-xs text-mute">{subtitle}</span>
      </span>
    </>
  );
  return asLink
    ? <Link href="/" className="flex min-h-tap min-w-0 items-center gap-2.5" aria-label="ASSA VCP home">{inner}</Link>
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
        className={buttonClass ?? `flex h-14 items-center gap-1.5 whitespace-nowrap border-b-4 px-2 pt-1 text-note -outline-offset-4 ${
          active ? 'border-gold font-extrabold text-ink' : 'border-transparent font-semibold text-mute hover:text-ink'
        }`}
      >
        {label}
        <ChevronDown size={14} aria-hidden className={`${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div role="menu" className={`absolute top-full z-50 mt-[3px] w-64 border-2 border-t-0 border-ink bg-page p-1.5 shadow-lg ${align === 'right' ? 'right-0' : 'right-0 xl:right-auto xl:left-0'}`}>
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
      className={`flex items-center gap-3 px-3 ${large ? 'min-h-12 text-body' : 'min-h-tap text-note'} ${
        active ? 'bg-ink font-extrabold text-page' : 'font-semibold text-ink hover:bg-soft'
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
        <p className="truncate text-body font-bold text-ink">{user.full_name}</p>
        <p className="truncate text-note text-mute">
          {user.user_id} · <span className="font-semibold text-ink">{user.role}</span>
        </p>
      </div>
    </div>
  );

  return (
    <>
      <header
        id="app-header"
        data-mode={mode}
        className={`relative z-40 border-b-[3px] border-ink bg-page print:hidden ${compact ? '' : 'lg:sticky lg:top-0'}`}
      >
        <div className={`mx-auto flex max-w-7xl items-center gap-3 px-3 sm:px-4 ${compact ? 'h-12' : 'h-14'}`}>
          {compact ? (
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center bg-ink text-xs font-extrabold text-page">VCP</span>
              <span className="truncate text-body font-extrabold text-ink">{title}</span>
            </div>
          ) : (
            <Brand asLink subtitle="Operasional gudang" />
          )}

          {!compact && (
            <nav aria-label="Main" className="ml-4 hidden items-center lg:flex">
              {barItems.map(item => {
                const active = isNavActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={`flex h-14 items-center whitespace-nowrap border-b-4 px-2 pt-1 text-note -outline-offset-4 ${
                      active ? 'border-gold font-extrabold text-ink' : 'border-transparent font-semibold text-mute hover:text-ink'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
              {toolItems.length > 0 && (
                <Popover
                  label={<><Wrench size={14} aria-hidden /> Alat bantu</>}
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
                    buttonClass="flex min-h-tap items-center gap-2 pl-1.5 pr-2.5 text-note font-semibold text-ink hover:bg-soft"
                    label={<><Avatar user={user} /><span className="hidden max-w-32 truncate whitespace-nowrap xl:inline">{user.full_name}</span></>}
                  >
                    {userSummary}
                    <div className="my-1 border-t border-line" />
                    <Link href="/profile" onClick={close} className="flex min-h-tap items-center gap-3 px-3 text-note font-semibold text-ink hover:bg-soft">
                      <UserRound size={18} aria-hidden /> Profil &amp; PIN
                    </Link>
                    <div className="px-2 py-2"><ThemeToggle /></div>
                    <button type="button" onClick={handleLogout} className="flex min-h-tap w-full items-center gap-3 px-3 text-note font-semibold text-bad-ink hover:bg-soft">
                      <LogOut size={18} aria-hidden /> Keluar
                    </button>
                  </Popover>
                ) : (
                  <div className="flex items-center gap-2">
                    <Popover
                      align="right"
                      open={isOpen('user')} onToggle={() => toggle('user')} onClose={close}
                      buttonClass="flex min-h-tap items-center gap-1 px-2.5 text-ink hover:bg-soft"
                      label={<><Moon size={16} aria-hidden /><span className="sr-only">Tampilan</span></>}
                    >
                      <div className="p-1"><ThemeToggle /></div>
                    </Popover>
                    <Link href="/login" className="flex min-h-tap items-center gap-1.5 bg-ink px-4 text-note font-bold text-page hover:opacity-90">
                      <LogIn size={16} aria-hidden /> Masuk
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
              className={`flex min-h-tap min-w-tap items-center justify-center gap-2 px-1.5 text-note font-bold text-ink hover:bg-soft ${compact ? '' : 'lg:hidden'}`}
            >
              {user ? <Avatar user={user} size="h-7 w-7 text-xs" /> : null}
              <Menu size={26} aria-hidden />
              <span className="sr-only sm:not-sr-only">Menu</span>
            </button>
          </div>
        </div>
      </header>

      {drawerOpen && (
        <div className="fixed inset-0 z-[950] print:hidden" role="dialog" aria-modal="true" aria-label="Menu" id="app-drawer">
          <div className="absolute inset-0 bg-black/70" onClick={close} aria-hidden />
          <div className="absolute inset-y-0 right-0 flex w-[min(20rem,88vw)] flex-col bg-page">
            <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b-[3px] border-ink px-3">
              <Brand asLink={false} subtitle="Operasional gudang" />
              <button type="button" onClick={close} autoFocus aria-label="Tutup menu" className="flex h-12 w-12 items-center justify-center text-ink hover:bg-soft">
                <X size={26} aria-hidden />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain px-3 py-3">
              {user && (
                <div className="mb-3 border-b border-line pb-2">
                  {userSummary}
                  <Link href="/profile" onClick={close} className="flex min-h-tap items-center gap-3 px-3 text-note font-semibold text-ink hover:bg-soft">
                    <UserRound size={18} aria-hidden /> Profil &amp; PIN
                  </Link>
                </div>
              )}

              <nav aria-label="Main">
                {NAV_GROUP_ORDER.map(group => {
                  const groupItems = items.filter(i => i.group === group);
                  if (groupItems.length === 0) return null;
                  return (
                    <div key={group} className="mb-3">
                      <p className="px-3 pb-1 text-note font-semibold text-mute">{NAV_GROUP_LABEL[group]}</p>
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

            <div className="shrink-0 space-y-2 border-t border-line p-3">
              <ThemeToggle />
              {user ? (
                <button type="button" onClick={handleLogout} className="flex min-h-12 w-full items-center justify-center gap-2 border-2 border-ink text-body font-bold text-ink hover:bg-soft">
                  <LogOut size={18} aria-hidden /> Keluar
                </button>
              ) : !loading ? (
                <Link href="/login" onClick={close} className="flex min-h-12 w-full items-center justify-center gap-2 bg-ink text-body font-bold text-page">
                  <LogIn size={18} aria-hidden /> Masuk
                </Link>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
