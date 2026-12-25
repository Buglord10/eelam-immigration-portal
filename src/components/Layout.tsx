import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { Flag, LevelBadge } from './ui';

const NAV_LINKS = [
  { label: 'Home', to: '/' },
  { label: 'Citizenship', to: '/#citizenship' },
  { label: 'Visas', to: '/#visas' },
  { label: 'Residency', to: '/#residency' },
  { label: 'Immigration Information', to: '/#information' },
  { label: 'FAQs', to: '/#faqs' },
];

function useActiveNav() {
  const location = useLocation();
  return (to: string): boolean => {
    const [path, hash = ''] = to.split('#');
    if (location.pathname !== path) return false;
    return (location.hash || '') === (hash ? `#${hash}` : '');
  };
}

function AccountAvatar({ level }: { level: number }) {
  const { me } = useAuth();
  const user = me?.user;
  if (!user) return null;
  const src = user.discord_avatar ? `https://cdn.discordapp.com/avatars/${user.discord_user_id}/${user.discord_avatar}.png?size=64` : null;
  return (
    <span className="relative inline-flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-royal-green text-sm font-bold text-white ring-2 ring-royal-gold">
      {src ? <img src={src} alt="" className="h-full w-full object-cover" /> : (user.discord_display_name ?? user.discord_username).charAt(0).toUpperCase()}
      <span className="sr-only">Level {level}</span>
    </span>
  );
}

export function Header() {
  const { me, loading, isOfficer } = useAuth();
  const [open, setOpen] = useState(false);
  const isActive = useActiveNav();
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname, location.hash]);

  const accountLink = me?.authenticated ? '/dashboard' : '/login';

  return (
    <header className="sticky top-0 z-40">
      <div className="bg-royal-burgundy text-ivory">
        <div className="container-page flex h-8 items-center justify-between text-[11px] tracking-wide sm:text-xs">
          <span className="flex items-center gap-2">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-royal-gold" aria-hidden="true" />
            An official service of the Kingdom of Eelam
          </span>
          <span className="hidden sm:inline">Immigration and Citizenship Authority</span>
        </div>
      </div>
      <div className="border-b border-line bg-ivory/95 backdrop-blur">
        <div className="container-page flex h-[72px] items-center justify-between gap-4">
          <Link to="/" className="flex min-w-0 items-center gap-3" aria-label="Immigration and Citizenship Authority — Kingdom of Eelam, home">
            <Flag className="h-12 w-auto shrink-0" />
            <span className="min-w-0 leading-tight">
              <span className="block truncate font-display text-[15px] font-bold text-royal-burgundy sm:text-lg">Immigration and Citizenship Authority</span>
              <span className="block text-[10px] font-bold tracking-[0.22em] text-royal-green uppercase sm:text-xs">Kingdom of Eelam</span>
            </span>
          </Link>

          <nav className="hidden items-center gap-0.5 xl:flex" aria-label="Main navigation">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className={`relative rounded-md px-3 py-2 text-sm font-semibold transition-colors ${
                  isActive(link.to) ? 'text-royal-green' : 'text-ink/75 hover:bg-royal-green-tint hover:text-royal-green'
                }`}
              >
                {link.label}
                {isActive(link.to) && <span className="absolute inset-x-3 -bottom-[1px] h-[2px] rounded-full bg-royal-gold" aria-hidden="true" />}
              </Link>
            ))}
          </nav>

          <div className="hidden items-center gap-2 lg:flex">
            {loading ? (
              <span className="h-9 w-32 animate-pulse rounded-lg bg-parchment" aria-hidden="true" />
            ) : me?.authenticated ? (
              <>
                {isOfficer && (
                  <Link to="/admin" className="btn-burgundy btn-sm hidden xl:inline-flex">
                    Officer Area
                  </Link>
                )}
                <Link to={accountLink} className="inline-flex items-center gap-2 rounded-lg border border-royal-green/30 bg-white px-2.5 py-1.5 text-sm font-semibold text-royal-green hover:bg-royal-green-tint">
                  <AccountAvatar level={me.user?.role_level ?? 1} />
                  <span>My Account</span>
                </Link>
              </>
            ) : (
              <Link to="/login" className="btn-gold btn-sm">
                Login with Discord
              </Link>
            )}
          </div>

          <button
            type="button"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line text-royal-green xl:hidden"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              {open ? <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" /> : <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />}
            </svg>
          </button>
        </div>

        {open && (
          <div className="border-t border-line bg-ivory xl:hidden">
            <nav className="container-page flex flex-col py-3" aria-label="Mobile navigation">
              {NAV_LINKS.map((link) => (
                <Link
                  key={link.to}
                  to={link.to}
                  onClick={() => setOpen(false)}
                  className={`rounded-md px-3 py-2.5 text-sm font-semibold ${
                    isActive(link.to) ? 'bg-royal-green-tint text-royal-green' : 'text-ink/80 hover:bg-parchment'
                  }`}
                >
                  {link.label}
                </Link>
              ))}
              <div className="my-2 h-px bg-line" />
              {me?.authenticated ? (
                <>
                  <Link to="/dashboard" onClick={() => setOpen(false)} className="btn-outline w-full">
                    My Account
                  </Link>
                  {isOfficer && (
                    <Link to="/admin" onClick={() => setOpen(false)} className="btn-burgundy mt-2 w-full">
                      Officer Area
                    </Link>
                  )}
                  <Link to="/apply" onClick={() => setOpen(false)} className="btn-primary mt-2 w-full">
                    Apply for a service
                  </Link>
                </>
              ) : (
                <Link to="/login" onClick={() => setOpen(false)} className="btn-gold w-full">
                  Login with Discord
                </Link>
              )}
            </nav>
          </div>
        )}
      </div>
    </header>
  );
}

export function Footer() {
  const { me } = useAuth();
  return (
    <footer className="mt-16 bg-royal-green-deep text-ivory/85">
      <div className="gold-rule" />
      <div className="container-page grid gap-10 py-12 md:grid-cols-2 lg:grid-cols-4">
        <div>
          <div className="flex items-center gap-3">
            <Flag className="h-12 w-auto" />
            <div className="leading-tight">
              <p className="font-display text-base font-bold text-white">Immigration and Citizenship Authority</p>
              <p className="text-[11px] font-bold tracking-[0.2em] text-royal-gold uppercase">Kingdom of Eelam</p>
            </div>
          </div>
          <p className="mt-4 text-sm leading-relaxed text-ivory/70">
            The official authority for citizenship, visas, work permits and permanent residency in the Kingdom of Eelam. Every decision is recorded in the National Immigration Register.
          </p>
        </div>
        <div>
          <h3 className="kicker text-royal-gold">Services</h3>
          <ul className="mt-3 space-y-2 text-sm">
            <li><Link to="/#citizenship" className="hover:text-royal-gold">Citizenship</Link></li>
            <li><Link to="/#visas" className="hover:text-royal-gold">Visas and Work Permits</Link></li>
            <li><Link to="/#residency" className="hover:text-royal-gold">Permanent Residency</Link></li>
            <li><Link to={me?.authenticated ? '/apply' : '/login'} className="hover:text-royal-gold">Apply now</Link></li>
          </ul>
        </div>
        <div>
          <h3 className="kicker text-royal-gold">The Authority</h3>
          <ul className="mt-3 space-y-2 text-sm">
            <li><Link to="/#information" className="hover:text-royal-gold">Immigration Information</Link></li>
            <li><Link to="/#faqs" className="hover:text-royal-gold">FAQs</Link></li>
            <li><Link to="/verify" className="hover:text-royal-gold">Verify a document</Link></li>
            <li><Link to={me?.authenticated ? '/dashboard' : '/login'} className="hover:text-royal-gold">My Account</Link></li>
          </ul>
        </div>
        <div>
          <h3 className="kicker text-royal-gold">Contact</h3>
          <ul className="mt-3 space-y-2 text-sm text-ivory/80">
            <li>Immigration Office, Royal Capital</li>
            <li>Kingdom of Eelam</li>
            <li>
              <a href="mailto:immigration@kingdom-of-eelam.example" className="underline decoration-royal-gold/50 underline-offset-4 hover:text-royal-gold">
                immigration@kingdom-of-eelam.example
              </a>
            </li>
            <li>Discord: the official Kingdom of Eelam server</li>
          </ul>
          {!me?.authenticated && (
            <Link to="/login" className="btn-gold btn-sm mt-4">
              Login with Discord
            </Link>
          )}
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="container-page flex flex-col items-start justify-between gap-2 py-4 text-xs text-ivory/55 sm:flex-row sm:items-center">
          <span>© {new Date().getFullYear()} Kingdom of Eelam — Immigration and Citizenship Authority</span>
          <span>Official portal · Records held in the National Immigration Register</span>
        </div>
      </div>
    </footer>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="flex-1">{children}</main>
      <Footer />
    </div>
  );
}

export function AdminLayout({
  title,
  children,
  actions,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  const { me, isSenior, isKing } = useAuth();
  const tabs = [
    { to: '/admin', label: 'Applications', end: true },
    { to: '/admin/register', label: 'Immigration Register' },
    { to: '/admin/statistics', label: 'Statistics' },
    ...(isSenior ? [{ to: '/admin/officers', label: 'Officers' }] : []),
    ...(isKing ? [{ to: '/admin/settings', label: 'Settings' }] : []),
  ];
  return (
    <div className="min-h-[70vh] bg-parchment/50">
      <div className="hero-pattern text-ivory">
        <div className="container-page py-7">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Flag className="h-11 w-auto" />
              <div>
                <p className="kicker text-royal-gold">Immigration and Citizenship Authority</p>
                <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">{title}</h1>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {actions}
              {me?.user && (
                <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-ivory ring-1 ring-white/20">
                  <span>{me.user.discord_display_name ?? me.user.discord_username}</span>
                  <LevelBadge level={me.user.role_level} />
                </span>
              )}
            </div>
          </div>
          <nav className="mt-6 flex gap-1 overflow-x-auto pb-0.5" aria-label="Officer area">
            {tabs.map((tab) => (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  `rounded-t-lg px-4 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors ${
                    isActive ? 'bg-ivory text-royal-green' : 'text-ivory/80 hover:bg-white/10 hover:text-white'
                  }`
                }
              >
                {tab.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </div>
      <div className="container-page py-7">{children}</div>
    </div>
  );
}

/** Small centred shell for login, onboarding and verification pages. */
export function SimpleShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  return (
    <div className="container-page py-10">
      <button type="button" onClick={() => navigate(-1)} className="btn-ghost btn-sm mb-4 -ml-2">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M15 6l-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Back
      </button>
      {children}
    </div>
  );
}
