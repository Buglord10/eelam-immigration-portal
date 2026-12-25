import { useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Flag, Spinner } from '../components/ui';
import { useAuth } from '../lib/auth';

const ERRORS: Record<string, string> = {
  discord_denied: 'You cancelled the Discord authorisation. Nothing was changed.',
  oauth_state: 'Your sign-in session expired or was not valid. Please try again.',
  oauth_exchange: 'Discord did not complete the sign-in. Please try again in a moment.',
  not_configured: 'Discord sign-in is not configured yet. Ask the administrator to set DISCORD_CLIENT_ID.',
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
          <p className="mt-2 font-display text-2xl font-bold text-white">Immigration and Citizenship Authority</p>
          <p className="mt-1 text-sm text-ivory/75">Secure applicant and officer portal</p>
        </div>

        <div className="px-6 py-9 sm:px-10">
          <p className="kicker text-royal-green">My Account</p>
          <h1 className="mt-2 font-display text-3xl font-bold text-royal-burgundy">Sign in to the Portal</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Use your Discord account to sign in. The Authority uses your Discord user ID as your identity. Your username can change, so it is never used to identify you.
          </p>

          {errorCode && (
            <div role="alert" className="mt-5 rounded-lg border border-royal-burgundy/30 bg-royal-burgundy-tint px-4 py-3 text-sm text-royal-burgundy">
              {ERRORS[errorCode] ?? 'Sign-in failed. Please try again.'}
            </div>
          )}

          <a href="/api/auth/login" className="btn-gold mt-6 w-full py-3.5 text-base">
            <DiscordIcon />
            Login with Discord
          </a>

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
