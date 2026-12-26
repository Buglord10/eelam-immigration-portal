import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Flag, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { PublicConfig, SetupStatus } from '../lib/types';

const DEMO_ACCOUNTS = [
  { persona: 'applicant', title: 'Applicant', name: 'Alex Applicant', note: 'Apply for services and track your applications.' },
  { persona: 'officer', title: 'Immigration Officer', name: 'Morgan Officer', note: 'Review and decide standard applications.' },
  { persona: 'senior', title: 'Senior Officer', name: 'Sofia Senior', note: 'Decide citizenship and residency applications.' },
  { persona: 'king', title: 'King / Super Administrator', name: 'King Eelam', note: 'Full access, officers and settings.' },
];

const ERRORS: Record<string, string> = {
  discord_denied: 'You cancelled the Discord authorisation. Nothing was changed.',
  oauth_state: 'Your sign-in session expired or was not valid. Please try again.',
  oauth_exchange: 'Discord did not complete the sign-in. Please try again in a moment.',
  not_configured: 'Discord sign-in is not configured yet. Ask the administrator to add the Discord settings in Admin -> Settings -> Discord and integrations.',
};

function DiscordIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
      <path d="M20.32 4.37a19.8 19.8 0 00-4.89-1.52.07.07 0 00-.08.04c-.21.37-.44.86-.6 1.25a18.3 18.3 0 00-5.5 0 12.6 12.6 0 00-.61-1.25.08.08 0 00-.08-.04 19.7 19.7 0 00-4.88 1.52.07.07 0 00-.04.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 00.03.05 19.9 19.9 0 006 3.03.08.08 0 00.08-.03c.46-.63.87-1.3 1.22-2a.08.08 0 00-.04-.11 13.1 13.1 0 01-1.87-.9.08.08 0 01-.01-.13l.37-.3a.07.07 0 01.08 0 14.2 14.2 0 0012.08 0 .07.07 0 01.08 0l.37.3a.08.08 0 01-.01.13c-.6.35-1.22.65-1.87.9a.08.08 0 00-.04.1c.36.7.77 1.37 1.22 2a.08.08 0 00.08.04 19.8 19.8 0 006-3.03.08.08 0 00.04-.05c.5-5.18-.84-9.68-3.55-13.66a.06.06 0 00-.03-.03zM8.02 15.33c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.96 2.42-2.16 2.42zm7.97 0c-1.18 0-2.15-1.08-2.15-2.42 0-1.33.95-2.42 2.15-2.42 1.22 0 2.18 1.1 2.16 2.42 0 1.34-.94 2.42-2.16 2.42z" />
    </svg>
  );
}

export default function Login() {
  const { me, loading } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const errorCode = params.get('error');
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [setup, setSetup] = useState<SetupStatus | null>(null);

  useEffect(() => {
    let active = true;
    api<PublicConfig>('/api/public/config')
      .then((data) => {
        if (active) setConfig(data);
      })
      .catch(() => undefined);
    api<SetupStatus>('/api/setup/status')
      .then((data) => {
        if (active) setSetup(data);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!loading && me?.authenticated) {
      navigate(me.profile?.onboarding_complete ? '/dashboard' : '/onboarding', { replace: true });
    }
  }, [loading, me, navigate]);

  if (loading || me?.authenticated) return <Spinner label="Checking your session…" />;

  return (
    <div className="container-page py-12">
      <div className="mx-auto grid max-w-4xl overflow-hidden rounded-2xl border border-line bg-white shadow-xl lg:grid-cols-[0.9fr_1.1fr]">
        <div className="hero-pattern flex flex-col items-center justify-center px-8 py-10 text-center text-ivory">
          <div className="rounded-xl bg-white p-5 shadow-lg">
            <Flag className="h-32 w-auto sm:h-40" />
          </div>
          <p className="mt-5 text-[11px] font-bold tracking-[0.22em] text-royal-gold uppercase">Official flag of the Kingdom of Eelam</p>
          <p className="mt-2 font-display text-2xl font-bold text-white">Government of the Kingdom of Eelam</p>
          <p className="mt-1 text-sm text-ivory/75">Secure portal for citizens, applicants and officers</p>
        </div>

        <div className="px-6 py-9 sm:px-10">
          <p className="kicker text-royal-green">My Account</p>
          <h1 className="mt-2 font-display text-3xl font-bold text-royal-burgundy">Sign in to the Portal</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            {config?.demo_mode
              ? 'This is a demo preview. Sign in as one of the test accounts below. Discord sign-in is switched off.'
              : 'Use your Discord account to sign in. The Government uses your Discord user ID as your identity. Your username can change, so it is never used to identify you.'}
          </p>

          {errorCode && (
            <div role="alert" className="mt-5 rounded-lg border border-royal-burgundy/30 bg-royal-burgundy-tint px-4 py-3 text-sm text-royal-burgundy">
              {ERRORS[errorCode] ?? 'Sign-in failed. Please try again.'}
            </div>
          )}

          {config === null ? (
            <div className="mt-6 h-12 w-full animate-pulse rounded-lg bg-parchment" aria-hidden="true" />
          ) : config.demo_mode ? (
            <div className="mt-6">
              <p className="kicker text-royal-green">Demo accounts</p>
              <p className="mt-1.5 text-sm text-muted">Choose a role to open the portal.</p>
              <div className="mt-4 grid gap-2.5">
                {DEMO_ACCOUNTS.map((account) => (
                  <form key={account.persona} method="post" action="/api/auth/demo">
                    <input type="hidden" name="persona" value={account.persona} />
                    <button type="submit" className="w-full rounded-lg border border-royal-green/25 bg-white px-4 py-3 text-left transition-colors hover:border-royal-green hover:bg-royal-green-tint">
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-royal-burgundy">{account.title}</span>
                        <span className="text-xs text-muted">{account.name}</span>
                      </span>
                      <span className="mt-0.5 block text-xs text-muted">{account.note}</span>
                    </button>
                  </form>
                ))}
              </div>
              <p className="mt-3 text-xs text-muted">
                Demo data is stored in a local test database. Nothing here affects the live Kingdom services.
              </p>
            </div>
          ) : setup?.needs_setup ? (
            <div className="mt-6 rounded-xl border border-royal-gold/60 bg-royal-gold-tint p-5">
              <p className="font-display text-lg font-bold text-royal-burgundy">First-time setup</p>
              <p className="mt-1 text-sm text-ink/80">
                The portal has no accounts yet and Discord sign-in is not configured. Open the setup page to add your Discord settings in the app.
              </p>
              <Link to="/setup" className="btn-primary mt-4 w-full justify-center">
                Open the setup page
              </Link>
            </div>
          ) : (
            <a href="/api/auth/login" className="btn-gold mt-6 w-full py-3.5 text-base">
              <DiscordIcon />
              Login with Discord
            </a>
          )}

          {!config?.demo_mode && (
            <div className="mt-6 space-y-3 text-sm text-ink/75">
              <p className="flex gap-2.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-royal-gold" aria-hidden="true" />
                First time here? Signing in creates your applicant record automatically.
              </p>
              <p className="flex gap-2.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-royal-gold" aria-hidden="true" />
                After the first sign-in you link your Minecraft username and full name.
              </p>
              <p className="flex gap-2.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-royal-gold" aria-hidden="true" />
                The Authority only reads your basic Discord profile (ID, username and avatar). It never posts as you.
              </p>
            </div>
          )}

          <div className="mt-7 border-t border-line pt-5 text-xs text-muted">
            <p>
              Officers and the King / Super Administrator sign in on this same page. Your permissions decide what you can open in the Officer Area.
            </p>
            <p className="mt-2">
              Need to check a document instead?{' '}
              <Link to="/verify" className="font-semibold text-royal-green underline underline-offset-2">
                Verify a document
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
