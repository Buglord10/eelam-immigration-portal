import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ErrorBanner, Flag, Spinner } from '../components/ui';
import { ApiError, api } from '../lib/api';
import type { SetupStatus } from '../lib/types';

const EMPTY_FORM = { clientId: '', clientSecret: '', botToken: '', guildId: '', kingId: '' };

export default function Setup() {
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; details?: unknown } | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    api<SetupStatus>('/api/setup/status')
      .then(setStatus)
      .catch(() => setLoadError(true));
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/api/setup', {
        method: 'POST',
        body: {
          discord_client_id: form.clientId.trim(),
          discord_client_secret: form.clientSecret.trim(),
          discord_bot_token: form.botToken.trim(),
          discord_guild_id: form.guildId.trim(),
          king_discord_id: form.kingId.trim(),
        },
      });
      setDone(true);
      setForm(EMPTY_FORM);
    } catch (err) {
      if (err instanceof ApiError) setError({ message: err.message, details: err.details });
      else setError({ message: 'Setup could not be saved. Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  const callbackUrl = typeof window !== 'undefined' ? `${window.location.origin}/api/auth/callback` : '';

  return (
    <div className="container-page py-10">
      <div className="mx-auto max-w-2xl">
        <div className="card overflow-hidden">
          <div className="hero-pattern flex items-center gap-4 px-6 py-6 text-ivory">
            <div className="rounded-lg bg-white p-2">
              <Flag className="h-11 w-auto" />
            </div>
            <div>
              <p className="kicker text-royal-gold">Government of the Kingdom of Eelam</p>
              <h1 className="font-display text-2xl font-bold text-white">First-time setup</h1>
            </div>
          </div>

          <div className="px-6 py-7">
            {loadError && <ErrorBanner message="The setup status could not be loaded. Please refresh the page." />}
            {!status && !loadError && <Spinner label="Checking setup…" />}

            {status && done && (
              <div>
                <div className="rounded-lg border border-royal-green/25 bg-royal-green-tint px-4 py-3 text-sm text-royal-green-dark">
                  Discord settings saved. You can now sign in.
                </div>
                <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm text-ink/80">
                  <li>The first account that signs in with Discord becomes King / Super Administrator (level 4), unless you entered a King Discord user ID.</li>
                  <li>After you sign in, open Admin → Settings to add role IDs and change Discord settings.</li>
                  <li>To change Discord settings later, open Admin → Settings → Discord and integrations.</li>
                </ul>
                <Link to="/login" className="btn-primary mt-5 w-full justify-center">
                  Go to sign in
                </Link>
              </div>
            )}

            {status && !done && !status.needs_setup && status.discord_configured && (
              <div>
                <p className="font-display text-lg font-bold text-royal-burgundy">Setup is complete</p>
                <p className="mt-1 text-sm text-muted">Discord sign-in is already configured. Sign in to use the portal.</p>
                <Link to="/login" className="btn-primary mt-5">
                  Go to sign in
                </Link>
              </div>
            )}

            {status && !done && !status.needs_setup && !status.discord_configured && (
              <div>
                <p className="font-display text-lg font-bold text-royal-burgundy">First-time setup is closed</p>
                <p className="mt-1 text-sm text-muted">
                  The portal already has accounts, so the setup page cannot be used. Sign in and open Admin → Settings → Discord and integrations to add the Discord values.
                </p>
                <Link to="/login" className="btn-primary mt-5">
                  Go to sign in
                </Link>
              </div>
            )}

            {status && !done && status.needs_setup && (
              <form onSubmit={submit} className="space-y-4">
                <p className="text-sm leading-relaxed text-ink/80">
                  The portal needs a Discord application to sign people in. Enter the values from the{' '}
                  <a href="https://discord.com/developers/applications" target="_blank" rel="noreferrer" className="font-semibold text-royal-green underline underline-offset-2">
                    Discord Developer Portal
                  </a>
                  . They are stored in the portal database, so you do not need to add them as Cloudflare secrets.
                </p>

                {error && <ErrorBanner message={error.message} details={error.details} />}

                <div className="rounded-lg border border-line bg-parchment/50 px-4 py-3 text-xs text-ink/75">
                  <p className="font-semibold text-ink">OAuth2 Redirect URL to add in Discord</p>
                  <p className="mt-1 font-mono break-all text-royal-green">{callbackUrl}</p>
                  <p className="mt-1 text-muted">Discord Developer Portal → your application → OAuth2 → Redirects → Add Redirect.</p>
                </div>

                <div>
                  <label htmlFor="setup-client-id" className="label">Discord Client ID (Application ID)</label>
                  <input
                    id="setup-client-id"
                    className="input font-mono text-sm"
                    required
                    value={form.clientId}
                    onChange={(e) => setForm((prev) => ({ ...prev, clientId: e.target.value.trim() }))}
                    placeholder="e.g. 123456789012345678"
                  />
                </div>
                <div>
                  <label htmlFor="setup-client-secret" className="label">Discord Client Secret</label>
                  <input
                    id="setup-client-secret"
                    type="password"
                    autoComplete="off"
                    className="input font-mono text-sm"
                    required
                    value={form.clientSecret}
                    onChange={(e) => setForm((prev) => ({ ...prev, clientSecret: e.target.value }))}
                    placeholder="OAuth2 → Client Secret"
                  />
                </div>
                <div>
                  <label htmlFor="setup-bot-token" className="label">Discord Bot Token <span className="font-normal text-muted">· optional now, needed for role sync and DMs</span></label>
                  <input
                    id="setup-bot-token"
                    type="password"
                    autoComplete="off"
                    className="input font-mono text-sm"
                    value={form.botToken}
                    onChange={(e) => setForm((prev) => ({ ...prev, botToken: e.target.value }))}
                    placeholder="Bot → Reset Token"
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="setup-guild-id" className="label">Discord Server (Guild) ID</label>
                    <input
                      id="setup-guild-id"
                      className="input font-mono text-sm"
                      inputMode="numeric"
                      value={form.guildId}
                      onChange={(e) => setForm((prev) => ({ ...prev, guildId: e.target.value.replace(/[^0-9]/g, '') }))}
                      placeholder="Optional"
                    />
                  </div>
                  <div>
                    <label htmlFor="setup-king-id" className="label">King Discord user ID</label>
                    <input
                      id="setup-king-id"
                      className="input font-mono text-sm"
                      inputMode="numeric"
                      value={form.kingId}
                      onChange={(e) => setForm((prev) => ({ ...prev, kingId: e.target.value.replace(/[^0-9]/g, '') }))}
                      placeholder="Optional"
                    />
                  </div>
                </div>
                <p className="text-xs text-muted">
                  If you leave the King Discord user ID empty, the first account that signs in becomes King / Super Administrator.
                </p>

                <div className="flex flex-wrap items-center gap-3 border-t border-line pt-5">
                  <button type="submit" className="btn-primary" disabled={busy}>
                    {busy ? 'Saving…' : 'Save Discord settings'}
                  </button>
                  <Link to="/login" className="btn-ghost btn-sm">
                    Back to sign in
                  </Link>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
