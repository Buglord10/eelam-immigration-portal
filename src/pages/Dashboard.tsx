import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { EmptyState, ErrorBanner, Flag, InfoNote, SignInRequired, Spinner, StatusBadge } from '../components/ui';
import { ApiError, api, downloadFile } from '../lib/api';
import { useAuth } from '../lib/auth';
import { LEVEL_LABELS, daysUntil, formatDate, relativeTime } from '../lib/format';
import type { ApplicationSummary, DashboardData, PublicConfig } from '../lib/types';

type FilterKey = 'all' | 'open' | 'approved' | 'rejected' | 'closed';

const FILTERS: { key: FilterKey; label: string; statuses: string[] | null }[] = [
  { key: 'all', label: 'All', statuses: null },
  { key: 'open', label: 'Open', statuses: ['draft', 'submitted', 'under_review', 'additional_info_required'] },
  { key: 'approved', label: 'Approved', statuses: ['approved'] },
  { key: 'rejected', label: 'Rejected', statuses: ['rejected'] },
  { key: 'closed', label: 'Withdrawn / Expired', statuses: ['withdrawn', 'expired'] },
];

function StatCard({ label, children, tone = 'green' }: { label: string; children: React.ReactNode; tone?: 'green' | 'burgundy' | 'gold' }) {
  const bar = tone === 'green' ? 'bg-royal-green' : tone === 'burgundy' ? 'bg-royal-burgundy' : 'bg-royal-gold';
  return (
    <div className="card overflow-hidden">
      <div className={`h-1 ${bar}`} />
      <div className="p-4 sm:p-5">
        <p className="text-[11px] font-bold tracking-wider text-muted uppercase">{label}</p>
        <div className="mt-2">{children}</div>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { me, loading, csrf, logout, refresh } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<DashboardData | null>(null);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [editing, setEditing] = useState(false);
  const [mc, setMc] = useState('');
  const [fullName, setFullName] = useState('');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [dashboard, publicConfig] = await Promise.all([api<DashboardData>('/api/me/dashboard'), api<PublicConfig>('/api/public/config').catch(() => null)]);
      setData(dashboard);
      setConfig(publicConfig);
      setMc(dashboard.profile.minecraft_username ?? '');
      setFullName(dashboard.profile.full_name ?? '');
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await refresh();
        return;
      }
      setError('Your dashboard could not be loaded. Please try again.');
    }
  }, [refresh]);

  useEffect(() => {
    if (!loading && me?.authenticated) void load();
  }, [loading, me?.authenticated, load]);

  if (loading) return <Spinner label="Loading your dashboard…" />;
  if (!me?.authenticated) return <div className="container-page py-12"><SignInRequired /></div>;
  if (me.profile && !me.profile.onboarding_complete) return <Navigate to="/onboarding" replace />;

  const token = csrf ?? data?.csrf_token ?? null;

  const onLogout = async () => {
    await logout();
    navigate('/');
  };

  const markAllRead = async () => {
    try {
      await api('/api/me/notifications/read-all', { method: 'POST', csrf: token });
      await load();
    } catch {
      setError('Notifications could not be updated. Please try again.');
    }
  };

  const startRenewal = async (summary: ApplicationSummary) => {
    setBusy(summary.id);
    setNotice(null);
    try {
      const detail = await api<{ application: { id: string } }>('/api/me/applications', {
        method: 'POST',
        csrf: token,
        body: { service_type: summary.service_type, renewal_of_application_id: summary.id },
      });
      navigate(`/applications/${detail.application.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'A renewal could not be started.');
    } finally {
      setBusy(null);
    }
  };

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    setProfileError(null);
    setNotice(null);
    try {
      await api('/api/me/profile', { method: 'PUT', csrf: token, body: { minecraft_username: mc.trim(), full_name: fullName.trim() || null } });
      await refresh();
      await load();
      setEditing(false);
      setNotice('Your profile was updated.');
    } catch (err) {
      setProfileError(err instanceof ApiError ? err.message : 'Your profile could not be saved.');
    }
  };

  const download = async (id: string, number: string) => {
    try {
      await downloadFile(`/api/documents/${id}/download`, `${number}.html`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The document could not be downloaded.');
    }
  };

  if (!data) {
    return (
      <div className="container-page py-10">
        {error ? <ErrorBanner message={error} /> : <Spinner label="Loading your dashboard…" />}
      </div>
    );
  }

  const statuses = FILTERS.find((f) => f.key === filter)?.statuses ?? null;
  const applications = data.applications.filter((a) => !statuses || statuses.includes(a.status));
  const record = data.record;
  const visa = data.current_visa;
  const visaDays = daysUntil(visa?.expires_at);
  const reminderDays = config?.reminders.days ?? [7, 2];
  const reminderText = [...reminderDays].sort((a, b) => b - a).join(' and ');
  const unread = data.notifications.filter((n) => !n.read_at).length;
  const openCount = data.applications.filter((a) => ['draft', 'submitted', 'under_review', 'additional_info_required'].includes(a.status)).length;

  return (
    <div className="bg-parchment/40 pb-16">
      <div className="hero-pattern text-ivory">
        <div className="container-page flex flex-wrap items-end justify-between gap-5 py-9">
          <div>
            <p className="kicker flex items-center gap-2 text-royal-gold">
              <Flag className="h-5 w-auto" /> My Account · Government Portal
            </p>
            <h1 className="mt-2 font-display text-3xl font-bold text-white sm:text-4xl">
              Welcome, {data.user.discord_display_name ?? data.user.discord_username}
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-ivory/80">
              Your applications to all Government services, official documents and messages from officers are collected here.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/apply" className="btn-gold">
              Apply for a service
            </Link>
            <button type="button" onClick={onLogout} className="btn border border-white/35 bg-white/10 text-white hover:bg-white/20">
              Sign out
            </button>
          </div>
        </div>
      </div>

      <div className="container-page space-y-6 py-7">
        {error && <ErrorBanner message={error} />}
        {notice && <div className="rounded-lg border border-royal-green/25 bg-royal-green-tint px-4 py-3 text-sm text-royal-green-dark">{notice}</div>}

        {/* Status cards */}
        <div className="grid gap-4 md:grid-cols-3">
          <StatCard label="Citizenship status" tone="burgundy">
            {record?.citizenship_status === 'citizen' ? (
              <>
                <p className="flex items-center gap-2 font-display text-xl font-bold text-royal-burgundy">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-royal-green text-white" aria-hidden="true">
                    <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor"><path d="M8.3 14.6L4.7 11l1.2-1.2 2.4 2.4 5.8-6 1.2 1.2z" /></svg>
                  </span>
                  Citizen of the Kingdom
                </p>
                <p className="mt-1.5 text-sm text-ink/75">
                  {record.citizenship_route_name ?? 'Citizenship'} · granted {formatDate(record.citizenship_granted_at)}
                </p>
                <p className="mt-1 text-xs text-muted">Permanent. Never removed when a visa expires.</p>
              </>
            ) : (
              <>
                <p className="font-display text-xl font-bold text-ink/70">Not a citizen yet</p>
                <p className="mt-1.5 text-sm text-ink/70">Explore the citizenship routes on the home page and apply when you meet a route's requirements.</p>
                <Link to="/immigration#citizenship" className="btn-outline btn-sm mt-3">
                  Citizenship routes
                </Link>
              </>
            )}
          </StatCard>

          <StatCard label="Residency and current visa" tone="green">
            {record?.residency_status === 'permanent_resident' ? (
              <>
                <p className="font-display text-xl font-bold text-royal-green">Permanent Resident</p>
                <p className="mt-1.5 text-sm text-ink/75">
                  Record {data.residency?.record_number ?? '—'}
                  {data.residency?.review_due_at ? ` · review due ${formatDate(data.residency.review_due_at)}` : ''}
                </p>
                {visa && (
                  <p className="mt-2 text-sm text-ink/75">
                    Also holds {visa.service_name} ({visa.visa_number}) until {formatDate(visa.expires_at)}.
                  </p>
                )}
              </>
            ) : visa ? (
              <>
                <p className="font-display text-xl font-bold text-royal-green">{visa.service_name}</p>
                <p className="mt-1 text-sm text-ink/75">
                  {visa.visa_number} · expires <span className="font-semibold text-ink">{formatDate(visa.expires_at)}</span>
                </p>
                <p className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <span className={`badge ${visaDays !== null && visaDays <= 2 ? 'bg-royal-orange-tint text-royal-orange-dark border border-royal-orange/40' : 'bg-royal-gold-tint text-royal-gold-dark border border-royal-gold/60'}`}>
                    {visaDays !== null && visaDays > 0 ? `${visaDays} day${visaDays === 1 ? '' : 's'} remaining` : 'Expires today'}
                  </span>
                  <span className="text-muted">started {formatDate(visa.starts_at)}</span>
                </p>
              </>
            ) : (
              <>
                <p className="font-display text-xl font-bold text-ink/70">No active visa or residency</p>
                <p className="mt-1.5 text-sm text-ink/70">You need a visa or work permit to stay in the Kingdom unless you hold residency or citizenship.</p>
                <Link to="/apply" className="btn-outline btn-sm mt-3">
                  Apply for a visa
                </Link>
              </>
            )}
          </StatCard>

          <StatCard label="National register" tone="gold">
            <p className="font-mono text-xl font-bold text-royal-burgundy">{record?.internal_id ?? '—'}</p>
            <div className="mt-2 space-y-1.5 text-sm text-ink/75">
              <p>
                Minecraft: <span className="font-semibold text-ink">{data.profile.minecraft_username ?? 'Not linked'}</span>
              </p>
              <p className="flex flex-wrap items-center gap-2">
                Discord sync: <StatusBadge status={record?.discord_sync_status ?? 'not_required'} />
              </p>
              {record?.discord_sync_status === 'failed' && (
                <p className="text-xs text-royal-burgundy">
                  The Discord role could not be updated. Your status is not affected; an officer can retry the sync.
                </p>
              )}
            </div>
          </StatCard>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
          {/* Left column */}
          <div className="space-y-6">
            <section className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">My applications</h2>
                  <p className="text-xs text-muted">
                    {data.applications.length} total · {openCount} open
                  </p>
                </div>
                <Link to="/apply" className="btn-primary btn-sm">
                  New application
                </Link>
              </div>
              <div className="flex flex-wrap gap-1.5 border-b border-line px-4 py-3">
                {FILTERS.map((f) => {
                  const count = f.statuses ? data.applications.filter((a) => f.statuses!.includes(a.status)).length : data.applications.length;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setFilter(f.key)}
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                        filter === f.key ? 'bg-royal-green text-white' : 'bg-parchment text-ink/70 hover:bg-royal-green-tint'
                      }`}
                    >
                      {f.label} ({count})
                    </button>
                  );
                })}
              </div>
              <div className="divide-y divide-line">
                {applications.length === 0 && (
                  <div className="p-5">
                    <EmptyState title="No applications here yet">
                      Start a citizenship, visa or residency application and it will appear in this list.
                    </EmptyState>
                  </div>
                )}
                {applications.map((app) => (
                  <div key={app.id} className="px-5 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link to={`/applications/${app.id}`} className="font-display text-lg font-bold text-royal-burgundy hover:underline">
                            {app.service_name}
                          </Link>
                          <StatusBadge status={app.status} />
                        </div>
                        <p className="mt-1 text-xs text-muted">
                          {app.reference}
                          {app.renewal_of_reference ? ` · renewal of ${app.renewal_of_reference}` : ''} · created {formatDate(app.created_at)}
                          {app.submitted_at ? ` · submitted ${formatDate(app.submitted_at)}` : ''}
                          {app.decided_at ? ` · decided ${formatDate(app.decided_at)}` : ''}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        <Link to={`/applications/${app.id}`} className="btn-outline btn-sm">
                          {app.status === 'draft' || app.status === 'additional_info_required' ? 'Continue' : 'View'}
                        </Link>
                        {app.can_renew && (
                          <button type="button" className="btn-gold btn-sm" disabled={busy === app.id} onClick={() => startRenewal(app)}>
                            {busy === app.id ? 'Starting…' : 'Renew'}
                          </button>
                        )}
                      </div>
                    </div>
                    {app.status === 'additional_info_required' && app.info_request && (
                      <div className="mt-3 rounded-lg border border-royal-orange/40 bg-royal-orange-tint px-3.5 py-2.5 text-sm text-ink/85">
                        <span className="font-semibold text-royal-orange-dark">Officer request: </span>
                        {app.info_request}
                      </div>
                    )}
                    {app.status === 'rejected' && app.decision_reason && (
                      <p className="mt-2 text-sm text-ink/70">
                        <span className="font-semibold text-royal-burgundy">Reason: </span>
                        {app.decision_reason}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </section>

            <section className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Official documents</h2>
                  <p className="text-xs text-muted">Certificates, visas and permits issued to you. Download, print or verify them.</p>
                </div>
              </div>
              <div className="divide-y divide-line">
                {data.documents.length === 0 && (
                  <div className="p-5">
                    <EmptyState title="No documents yet">When an application is approved, your official document appears here.</EmptyState>
                  </div>
                )}
                {data.documents.map((doc) => (
                  <div key={doc.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-ink">{doc.title}</p>
                        <StatusBadge status={doc.status} />
                      </div>
                      <p className="mt-0.5 text-xs text-muted">
                        <span className="font-mono">{doc.document_number}</span> · issued {formatDate(doc.issued_at)}
                        {doc.expires_at ? ` · expires ${formatDate(doc.expires_at)}` : ' · permanent'}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <button type="button" className="btn-primary btn-sm" onClick={() => download(doc.id, doc.document_number)}>
                        Download
                      </button>
                      <Link to={`/verify/${doc.verify_code}`} className="btn-outline btn-sm">
                        Verify
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Right column */}
          <div className="space-y-6">
            <section className="card">
              <div className="card-header">
                <h2 className="card-title">Discord account</h2>
                <Link to="/onboarding" className="btn-ghost btn-sm" onClick={(e) => { e.preventDefault(); setEditing((v) => !v); }}>
                  {editing ? 'Cancel' : 'Edit profile'}
                </Link>
              </div>
              <div className="p-5">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-12 w-12 items-center justify-center overflow-hidden rounded-full bg-royal-green font-display text-lg font-bold text-white ring-2 ring-royal-gold">
                    {data.user.discord_avatar ? (
                      <img src={`https://cdn.discordapp.com/avatars/${data.user.discord_user_id}/${data.user.discord_avatar}.png?size=128`} alt="" className="h-full w-full object-cover" />
                    ) : (
                      (data.user.discord_display_name ?? data.user.discord_username).charAt(0).toUpperCase()
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">{data.user.discord_display_name ?? data.user.discord_username}</p>
                    <p className="text-sm text-muted">@{data.user.discord_username}</p>
                  </div>
                </div>
                <dl className="mt-4 space-y-2 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Discord user ID</dt>
                    <dd className="font-mono text-xs font-semibold text-ink">{data.user.discord_user_id}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Portal permission level</dt>
                    <dd className="font-semibold text-ink">
                      {data.user.role_level} · {LEVEL_LABELS[data.user.role_level]}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Minecraft username</dt>
                    <dd className="font-semibold text-ink">{data.profile.minecraft_username ?? '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Full name</dt>
                    <dd className="font-semibold text-ink">{data.profile.full_name ?? '—'}</dd>
                  </div>
                </dl>

                {editing && (
                  <form onSubmit={saveProfile} className="mt-4 space-y-3 rounded-lg border border-line bg-parchment/50 p-4">
                    {profileError && <ErrorBanner message={profileError} />}
                    <div>
                      <label htmlFor="edit-mc" className="label">Minecraft username</label>
                      <input id="edit-mc" className="input" value={mc} maxLength={16} onChange={(e) => setMc(e.target.value)} required />
                    </div>
                    <div>
                      <label htmlFor="edit-name" className="label">Full name</label>
                      <input id="edit-name" className="input" value={fullName} maxLength={120} onChange={(e) => setFullName(e.target.value)} />
                    </div>
                    <button type="submit" className="btn-primary btn-sm w-full">Save profile</button>
                  </form>
                )}
              </div>
            </section>

            <section className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Notifications</h2>
                  <p className="text-xs text-muted">{unread > 0 ? `${unread} unread` : 'You are up to date'}</p>
                </div>
                {unread > 0 && (
                  <button type="button" onClick={markAllRead} className="btn-outline btn-sm">
                    Mark all read
                  </button>
                )}
              </div>
              <div className="max-h-[420px] divide-y divide-line overflow-y-auto">
                {data.notifications.length === 0 && <p className="px-5 py-6 text-center text-sm text-muted">No notifications yet.</p>}
                {data.notifications.map((n) => (
                  <div key={n.id} className={`px-5 py-3.5 ${n.read_at ? '' : 'bg-royal-gold-tint/50'}`}>
                    <div className="flex items-start gap-2.5">
                      {!n.read_at && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-royal-gold ring-2 ring-royal-gold/30" aria-label="Unread" />}
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink">{n.title}</p>
                        <p className="mt-1 text-sm leading-snug whitespace-pre-line text-ink/75">{n.body}</p>
                        <p className="mt-1.5 flex items-center gap-2 text-xs text-muted">
                          {relativeTime(n.created_at)}
                          {n.application_id && (
                            <Link to={`/applications/${n.application_id}`} className="font-semibold text-royal-green hover:underline">
                              Open application
                            </Link>
                          )}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="card">
              <div className="card-header">
                <h2 className="card-title">Government announcements</h2>
              </div>
              <div className="space-y-3 p-5 text-sm">
                <InfoNote>
                  Visa expiry reminders are sent <strong>{reminderText}</strong> before the expiry date, and again on the expiry date. You can renew an approved visa from this dashboard.
                </InfoNote>
                <p className="text-ink/75">After every decision, the Authority updates your Discord role automatically and places the official document in this dashboard.</p>
                <p className="text-ink/75">Officers may ask for more information while an application is under review. Answer in the application itself, not in private messages.</p>
                <p className="text-xs text-muted">The Authority never asks for your Discord password or token.</p>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
