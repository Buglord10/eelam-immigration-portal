import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ErrorBanner, Flag, SignInRequired, Spinner } from '../components/ui';
import { ApiError, api } from '../lib/api';
import { useAuth } from '../lib/auth';

export default function Onboarding() {
  const { me, loading, csrf, refresh } = useAuth();
  const navigate = useNavigate();
  const [minecraft, setMinecraft] = useState(me?.profile?.minecraft_username ?? '');
  const [fullName, setFullName] = useState(me?.profile?.full_name ?? '');
  const [error, setError] = useState<{ message: string; details?: unknown } | null>(null);
  const [saving, setSaving] = useState(false);

  if (loading) return <Spinner label="Loading your account…" />;
  if (!me?.authenticated) return <div className="container-page py-12"><SignInRequired message="Sign in with Discord to finish your registration." /></div>;
  if (me.profile?.onboarding_complete && !saving) return <Navigate to="/dashboard" replace />;

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!/^[A-Za-z0-9_]{3,16}$/.test(minecraft.trim())) {
      setError({ message: 'Minecraft usernames are 3-16 characters: letters, numbers and underscores only.' });
      return;
    }
    setSaving(true);
    try {
      await api('/api/me/profile', {
        method: 'PUT',
        csrf,
        body: { minecraft_username: minecraft.trim(), full_name: fullName.trim() || null },
      });
      await refresh();
      navigate('/dashboard', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) setError({ message: err.message, details: err.details });
      else setError({ message: 'Your profile could not be saved. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="container-page py-12">
      <div className="mx-auto max-w-xl">
        <div className="card overflow-hidden">
          <div className="hero-pattern flex items-center gap-4 px-6 py-5 text-ivory">
            <div className="rounded-lg bg-white p-2">
              <Flag className="h-10 w-auto" />
            </div>
            <div>
              <p className="kicker text-royal-gold">Step 1 of 2 · Applicant registration</p>
              <h1 className="font-display text-2xl font-bold text-white">Link your Minecraft username</h1>
            </div>
          </div>
          <form onSubmit={onSubmit} className="space-y-5 px-6 py-7">
            <div className="rounded-lg border border-line bg-parchment/60 px-4 py-3 text-sm">
              <p className="text-muted">Signed in with Discord as</p>
              <p className="font-semibold text-ink">
                {me.user?.discord_display_name ?? me.user?.discord_username}{' '}
                <span className="font-normal text-muted">(@{me.user?.discord_username} · ID {me.user?.discord_user_id})</span>
              </p>
            </div>

            {error && <ErrorBanner message={error.message} details={error.details} />}

            <div>
              <label htmlFor="minecraft_username" className="label">
                Minecraft username <span className="text-royal-burgundy">*</span>
              </label>
              <input
                id="minecraft_username"
                className="input"
                value={minecraft}
                onChange={(e) => setMinecraft(e.target.value)}
                placeholder="e.g. EelamBuilder"
                maxLength={16}
                autoComplete="off"
                required
              />
              <p className="mt-1.5 text-xs text-muted">
                3-16 characters: letters, numbers and underscores. This username appears on your official documents. Each Minecraft username can be linked to only one Discord account.
              </p>
            </div>

            <div>
              <label htmlFor="full_name" className="label">
                Full name <span className="font-normal text-muted">(optional)</span>
              </label>
              <input
                id="full_name"
                className="input"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="As it should appear on official documents"
                maxLength={120}
                autoComplete="name"
              />
              <p className="mt-1.5 text-xs text-muted">You can also give your full name in each application.</p>
            </div>

            <button type="submit" className="btn-primary w-full py-3" disabled={saving}>
              {saving ? 'Saving…' : 'Save and open my dashboard'}
            </button>
            <p className="text-center text-xs text-muted">You can change these details later from your dashboard.</p>
          </form>
        </div>
      </div>
    </div>
  );
}
