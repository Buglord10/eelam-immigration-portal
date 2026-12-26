import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminLayout } from '../../components/Layout';
import { ErrorBanner, SignInRequired, Spinner } from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatDateTime } from '../../lib/format';
import type { IntegrationStatus, QuestionDef, ServiceDef, SettingSource } from '../../lib/types';

interface ExpirySettings {
  reminder_days: number[];
  sync_max_attempts: number;
  sync_retry_seconds: number;
  dm_max_attempts: number;
  info_request_days: number;
}

interface RoleMapping {
  key: string;
  label: string;
  description: string | null;
  role_id: string | null;
}

interface SettingsData {
  services: ServiceDef[];
  expiry: ExpirySettings;
  role_mappings: RoleMapping[];
  integrations: IntegrationStatus;
}

interface AuditRow {
  id: string;
  action: string;
  actor_name: string | null;
  actor_discord_id: string | null;
  entity_type: string | null;
  entity_id: string | null;
  details: unknown;
  created_at: string;
}

type Tab = 'services' | 'expiry' | 'roles' | 'integrations' | 'audit';

function SourceBadge({ source }: { source: SettingSource }) {
  const text = source === 'settings' ? 'Saved in settings' : source === 'environment' ? 'From environment' : 'Not set';
  const cls =
    source === 'settings'
      ? 'bg-royal-green-tint text-royal-green-dark border border-royal-green/25'
      : source === 'environment'
        ? 'bg-royal-gold-tint text-royal-gold-dark border border-royal-gold/60'
        : 'bg-parchment text-muted border border-line';
  return <span className={`badge ${cls}`}>{text}</span>;
}

function secretPlaceholder(field: { stored: boolean; configured: boolean }): string {
  if (field.stored) return 'Saved in settings — leave empty to keep';
  if (field.configured) return 'Using environment value — leave empty to keep';
  return 'Not set — paste a value';
}

const QUESTION_TYPES: QuestionDef['type'][] = ['text', 'textarea', 'select', 'checkbox', 'number', 'date', 'discord', 'minecraft', 'file'];

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function lines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function numOrNull(value: string): number | null {
  if (value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function Notice({ notice }: { notice: { tone: 'green' | 'gold'; text: string } | null }) {
  if (!notice) return null;
  return (
    <div className={`mb-4 rounded-lg border px-4 py-3 text-sm ${notice.tone === 'green' ? 'border-royal-green/25 bg-royal-green-tint text-royal-green-dark' : 'border-royal-gold/60 bg-royal-gold-tint text-ink/90'}`}>
      {notice.text}
    </div>
  );
}

export default function AdminSettings() {
  const { me, loading, csrf, refresh, isKing } = useAuth();
  const [tab, setTab] = useState<Tab>('services');
  const [data, setData] = useState<SettingsData | null>(null);
  const [services, setServices] = useState<ServiceDef[]>([]);
  const [selected, setSelected] = useState<string>('');
  const [expiry, setExpiry] = useState({ reminderDays: '', syncMax: '', syncRetry: '', dmMax: '', infoDays: '' });
  const [mappings, setMappings] = useState<Record<string, string>>({});
  const [resync, setResync] = useState(false);
  const [integrations, setIntegrations] = useState<IntegrationStatus | null>(null);
  const [integrationForm, setIntegrationForm] = useState({ clientId: '', guildId: '', kingId: '', clientSecret: '', botToken: '' });
  const [clearSecret, setClearSecret] = useState({ clientSecret: false, botToken: false });
  const [audit, setAudit] = useState<AuditRow[] | null>(null);
  const [notice, setNotice] = useState<{ tone: 'green' | 'gold'; text: string } | null>(null);
  const [error, setError] = useState<{ message: string; details?: unknown } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const applyData = useCallback((settings: SettingsData) => {
    setData(settings);
    setServices(clone(settings.services));
    setSelected((prev) => (settings.services.some((s) => s.code === prev) ? prev : settings.services[0]?.code ?? ''));
    setExpiry({
      reminderDays: settings.expiry.reminder_days.join(', '),
      syncMax: String(settings.expiry.sync_max_attempts),
      syncRetry: String(settings.expiry.sync_retry_seconds),
      dmMax: String(settings.expiry.dm_max_attempts),
      infoDays: String(settings.expiry.info_request_days),
    });
    const map: Record<string, string> = {};
    for (const m of settings.role_mappings) map[m.key] = m.role_id ?? '';
    setMappings(map);
    setIntegrations(settings.integrations);
    setIntegrationForm({
      clientId: settings.integrations.fields.discord_client_id.value,
      guildId: settings.integrations.fields.discord_guild_id.value,
      kingId: settings.integrations.fields.king_discord_id.value,
      clientSecret: '',
      botToken: '',
    });
    setClearSecret({ clientSecret: false, botToken: false });
  }, []);

  const load = useCallback(async () => {
    try {
      const settings = await api<SettingsData>('/api/admin/settings');
      applyData(settings);
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) await refresh();
      else setError({ message: 'Settings could not be loaded.' });
    }
  }, [applyData, refresh]);

  useEffect(() => {
    if (!loading && me?.authenticated && isKing) void load();
  }, [loading, me?.authenticated, isKing, load]);

  useEffect(() => {
    if (tab !== 'audit' || !isKing || loading || !me?.authenticated) return;
    api<{ items: AuditRow[] }>('/api/admin/audit?limit=100')
      .then((res) => setAudit(res.items))
      .catch(() => setAudit([]));
  }, [tab, isKing, loading, me?.authenticated]);

  if (loading) return <Spinner />;
  if (!me?.authenticated) return <div className="container-page py-12"><SignInRequired message="Sign in with Discord to open the officer area." /></div>;
  if (!isKing) {
    return (
      <AdminLayout title="Settings">
        <div className="card mx-auto max-w-lg p-8 text-center">
          <h2 className="font-display text-2xl font-bold text-royal-burgundy">Access restricted</h2>
          <p className="mt-2 text-sm text-muted">Settings, role mappings and permissions can only be changed by the King / Super Administrator (level 4).</p>
          <Link to="/admin" className="btn-primary mt-5">Back to applications</Link>
        </div>
      </AdminLayout>
    );
  }
  if (!data) {
    return <AdminLayout title="Settings">{error ? <ErrorBanner message={error.message} details={error.details} /> : <Spinner label="Loading settings…" />}</AdminLayout>;
  }

  const current = services.find((s) => s.code === selected) ?? null;

  const patchService = (code: string, patch: Partial<ServiceDef>) => {
    setServices((prev) => prev.map((s) => (s.code === code ? { ...s, ...patch } : s)));
  };

  const patchQuestion = (code: string, index: number, patch: Partial<QuestionDef>) => {
    setServices((prev) =>
      prev.map((s) => (s.code === code ? { ...s, questions: s.questions.map((q, i) => (i === index ? { ...q, ...patch } : q)) } : s)),
    );
  };

  const addQuestion = (code: string) => {
    setServices((prev) =>
      prev.map((s) => {
        if (s.code !== code) return s;
        let n = s.questions.length + 1;
        while (s.questions.some((q) => q.key === `new_question_${n}`)) n += 1;
        return { ...s, questions: [...s.questions, { key: `new_question_${n}`, label: 'New question', type: 'text', required: false }] };
      }),
    );
  };

  const removeQuestion = (code: string, index: number) => {
    setServices((prev) => prev.map((s) => (s.code === code ? { ...s, questions: s.questions.filter((_, i) => i !== index) } : s)));
  };

  const saveServices = async () => {
    setBusy('services');
    setError(null);
    setNotice(null);
    try {
      const res = await api<{ services: ServiceDef[] }>('/api/admin/settings/services', { method: 'PUT', csrf, body: { services } });
      setData((prev) => (prev ? { ...prev, services: res.services } : prev));
      setServices(clone(res.services));
      setNotice({ tone: 'green', text: 'Service configuration saved. New applications use the new rules immediately; submitted applications keep the form they were submitted with.' });
    } catch (err) {
      if (err instanceof ApiError) setError({ message: err.message, details: err.details });
      else setError({ message: 'The service configuration could not be saved.' });
    } finally {
      setBusy(null);
    }
  };

  const saveExpiry = async () => {
    setBusy('expiry');
    setError(null);
    setNotice(null);
    const reminderDays = expiry.reminderDays
      .split(/[,\s]+/)
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
      .map((part) => Number(part));
    const payload: ExpirySettings = {
      reminder_days: reminderDays,
      sync_max_attempts: Number(expiry.syncMax),
      sync_retry_seconds: Number(expiry.syncRetry),
      dm_max_attempts: Number(expiry.dmMax),
      info_request_days: Number(expiry.infoDays),
    };
    try {
      const res = await api<{ expiry: ExpirySettings }>('/api/admin/settings/expiry', { method: 'PUT', csrf, body: payload });
      setData((prev) => (prev ? { ...prev, expiry: res.expiry } : prev));
      setNotice({ tone: 'green', text: 'Expiry and reminder settings saved. The next scheduled run uses them.' });
    } catch (err) {
      if (err instanceof ApiError) setError({ message: err.message, details: err.details });
      else setError({ message: 'The expiry settings could not be saved.' });
    } finally {
      setBusy(null);
    }
  };

  const saveMappings = async () => {
    setBusy('roles');
    setError(null);
    setNotice(null);
    try {
      const res = await api<{ role_mappings: RoleMapping[]; resync: { queued: number } | null }>('/api/admin/settings/role-mappings', {
        method: 'PUT',
        csrf,
        body: {
          mappings: data.role_mappings.map((m) => ({ key: m.key, role_id: (mappings[m.key] ?? '').trim() || null })),
          resync,
        },
      });
      setData((prev) => (prev ? { ...prev, role_mappings: res.role_mappings } : prev));
      setResync(false);
      setNotice({
        tone: 'green',
        text: res.resync
          ? `Role mappings saved. Discord role sync was started for ${res.resync.queued} account${res.resync.queued === 1 ? '' : 's'}; check individual register records if any member is missing from the server.`
          : 'Role mappings saved. New decisions use the new role IDs immediately.',
      });
    } catch (err) {
      if (err instanceof ApiError) setError({ message: err.message, details: err.details });
      else setError({ message: 'The role mappings could not be saved.' });
    } finally {
      setBusy(null);
    }
  };

  const saveIntegrationSettings = async () => {
    setBusy('integrations');
    setError(null);
    setNotice(null);
    const body: Record<string, unknown> = {
      discord_client_id: integrationForm.clientId.trim(),
      discord_guild_id: integrationForm.guildId.trim(),
      king_discord_id: integrationForm.kingId.trim(),
    };
    if (clearSecret.clientSecret) body.discord_client_secret = null;
    else if (integrationForm.clientSecret.trim()) body.discord_client_secret = integrationForm.clientSecret.trim();
    if (clearSecret.botToken) body.discord_bot_token = null;
    else if (integrationForm.botToken.trim()) body.discord_bot_token = integrationForm.botToken.trim();
    try {
      const res = await api<{ integrations: IntegrationStatus }>('/api/admin/settings/integrations', { method: 'PUT', csrf, body });
      setData((prev) => (prev ? { ...prev, integrations: res.integrations } : prev));
      setIntegrations(res.integrations);
      setIntegrationForm((prev) => ({
        ...prev,
        clientId: res.integrations.fields.discord_client_id.value,
        guildId: res.integrations.fields.discord_guild_id.value,
        kingId: res.integrations.fields.king_discord_id.value,
        clientSecret: '',
        botToken: '',
      }));
      setClearSecret({ clientSecret: false, botToken: false });
      setNotice({ tone: 'green', text: 'Discord integration settings saved. They are used immediately for sign-in, role sync and direct messages.' });
    } catch (err) {
      if (err instanceof ApiError) setError({ message: err.message, details: err.details });
      else setError({ message: 'The integration settings could not be saved.' });
    } finally {
      setBusy(null);
    }
  };

  const tabs: { key: Tab; label: string }[] = [
    { key: 'services', label: 'Services, questions and criteria' },
    { key: 'expiry', label: 'Expiry and reminders' },
    { key: 'roles', label: 'Discord role mappings' },
    { key: 'integrations', label: 'Discord and integrations' },
    { key: 'audit', label: 'Audit log' },
  ];

  return (
    <AdminLayout title="Authority settings">
      <div className="mb-5 flex flex-wrap gap-1.5 rounded-xl border border-line bg-white p-1.5">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => { setTab(t.key); setNotice(null); setError(null); }}
            className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors ${tab === t.key ? 'bg-royal-green text-white' : 'text-ink/70 hover:bg-royal-green-tint'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <Notice notice={notice} />
      {error && <div className="mb-4"><ErrorBanner message={error.message} details={error.details} /></div>}

      {/* ------------------------------------------------------------ Services */}
      {tab === 'services' && (
        <div className="grid gap-6 xl:grid-cols-[300px_1fr]">
          <aside className="card h-fit overflow-hidden">
            <div className="card-header">
              <h2 className="card-title">Services</h2>
              <span className="text-xs text-muted">{services.length}</span>
            </div>
            <ul className="divide-y divide-line">
              {services.map((s) => (
                <li key={s.code}>
                  <button
                    type="button"
                    onClick={() => setSelected(s.code)}
                    className={`flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm ${selected === s.code ? 'bg-royal-green-tint font-semibold text-royal-green-dark' : 'text-ink/80 hover:bg-parchment/60'}`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate">{s.name}</span>
                      <span className="block truncate font-mono text-[10px] font-normal text-muted">{s.code}</span>
                    </span>
                    <span className={`badge shrink-0 ${s.active ? 'bg-royal-green text-white' : 'border border-line bg-parchment text-muted'}`}>{s.active ? 'Open' : 'Closed'}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="border-t border-line bg-parchment/50 p-3 text-xs text-muted">
              Changes apply to new applications. Submitted applications keep the form they were submitted with.
            </div>
          </aside>

          {current && (
            <section className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">{current.name}</h2>
                  <p className="font-mono text-xs text-muted">{current.code} · {current.category}</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" className="btn-ghost btn-sm" onClick={() => applyData(data)} disabled={busy !== null}>
                    Reset changes
                  </button>
                  <button type="button" className="btn-primary btn-sm" onClick={saveServices} disabled={busy !== null}>
                    {busy === 'services' ? 'Saving…' : 'Save all services'}
                  </button>
                </div>
              </div>

              <div className="space-y-6 p-5">
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="svc-name">Service name</label>
                    <input id="svc-name" className="input" value={current.name} onChange={(e) => patchService(current.code, { name: e.target.value })} />
                  </div>
                  <div>
                    <label className="label" htmlFor="svc-order">Display order</label>
                    <input id="svc-order" type="number" className="input" value={current.order} onChange={(e) => patchService(current.code, { order: Number(e.target.value) || 0 })} />
                  </div>
                  <div className="md:col-span-2">
                    <label className="label" htmlFor="svc-summary">Short summary (homepage cards)</label>
                    <input id="svc-summary" className="input" value={current.summary} onChange={(e) => patchService(current.code, { summary: e.target.value })} />
                  </div>
                  <div className="md:col-span-2">
                    <label className="label" htmlFor="svc-description">Description</label>
                    <textarea id="svc-description" className="input min-h-[90px]" value={current.description} onChange={(e) => patchService(current.code, { description: e.target.value })} />
                  </div>
                </div>

                <div className="grid gap-4 rounded-lg border border-line bg-parchment/40 p-4 sm:grid-cols-2 lg:grid-cols-3">
                  <label className="flex items-center gap-2.5 text-sm font-semibold text-ink">
                    <input type="checkbox" className="h-4 w-4 accent-[#006A44]" checked={current.active} onChange={(e) => patchService(current.code, { active: e.target.checked })} />
                    Open for new applications
                  </label>
                  <div>
                    <label className="label" htmlFor="svc-reviewer">Decision authority</label>
                    <select id="svc-reviewer" className="input" value={current.min_reviewer_level ?? 2} onChange={(e) => patchService(current.code, { min_reviewer_level: Number(e.target.value) })}>
                      <option value={2}>Level 2+ · Officer</option>
                      <option value={3}>Level 3+ · Senior Officer / King (sensitive)</option>
                    </select>
                  </div>
                  <label className="flex items-center gap-2.5 text-sm font-semibold text-ink">
                    <input type="checkbox" className="h-4 w-4 accent-[#006A44]" checked={current.renewal_allowed} onChange={(e) => patchService(current.code, { renewal_allowed: e.target.checked })} />
                    Renewals allowed
                  </label>
                  <div>
                    <label className="label" htmlFor="svc-validity">Validity (days) <span className="font-normal text-muted">· visas and licences; empty = permanent</span></label>
                    <input id="svc-validity" type="number" min={1} className="input" value={current.validity_days ?? ''} onChange={(e) => patchService(current.code, { validity_days: numOrNull(e.target.value) })} />
                  </div>
                  <div>
                    <label className="label" htmlFor="svc-max">Maximum validity an officer may set (days)</label>
                    <input id="svc-max" type="number" min={1} className="input" value={current.max_validity_days ?? ''} onChange={(e) => patchService(current.code, { max_validity_days: numOrNull(e.target.value) })} />
                  </div>
                  <div>
                    <label className="label" htmlFor="svc-renewal-validity">Renewal validity (days)</label>
                    <input id="svc-renewal-validity" type="number" min={1} className="input" value={current.renewal_validity_days ?? ''} onChange={(e) => patchService(current.code, { renewal_validity_days: numOrNull(e.target.value) })} />
                  </div>
                  <div>
                    <label className="label" htmlFor="svc-review-months">Residency review interval (months)</label>
                    <input id="svc-review-months" type="number" min={1} className="input" value={current.review_period_months ?? ''} onChange={(e) => patchService(current.code, { review_period_months: numOrNull(e.target.value) })} />
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="svc-eligibility">Eligibility criteria (one per line)</label>
                    <textarea id="svc-eligibility" className="input min-h-[130px]" value={current.eligibility.join('\n')} onChange={(e) => patchService(current.code, { eligibility: lines(e.target.value) })} />
                    <p className="mt-1 text-xs text-muted">Shown to applicants. Officers decide each application against these criteria; nothing is granted automatically.</p>
                  </div>
                  <div>
                    <label className="label" htmlFor="svc-conditions">Conditions of use (one per line)</label>
                    <textarea id="svc-conditions" className="input min-h-[130px]" value={current.conditions.join('\n')} onChange={(e) => patchService(current.code, { conditions: lines(e.target.value) })} />
                    <p className="mt-1 text-xs text-muted">Printed on official documents and shown on the application form.</p>
                  </div>
                </div>

                <div>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-lg font-bold text-royal-burgundy">Application questions</h3>
                      <p className="text-xs text-muted">The applicant form is built from this list. Question keys are used to store answers and must stay stable.</p>
                    </div>
                    <button type="button" className="btn-outline btn-sm" onClick={() => addQuestion(current.code)}>Add question</button>
                  </div>
                  <div className="space-y-3">
                    {current.questions.map((q, index) => (
                      <div key={`${current.code}-${index}`} className="rounded-lg border border-line bg-white p-3.5">
                        <div className="grid gap-3 md:grid-cols-12">
                          <div className="md:col-span-4">
                            <label className="label text-xs" htmlFor={`q-key-${index}`}>Question</label>
                            <input id={`q-key-${index}`} className="input py-2" value={q.label} onChange={(e) => patchQuestion(current.code, index, { label: e.target.value })} />
                          </div>
                          <div className="md:col-span-3">
                            <label className="label text-xs" htmlFor={`q-keyname-${index}`}>Key</label>
                            <input
                              id={`q-keyname-${index}`}
                              className="input py-2 font-mono text-xs"
                              value={q.key}
                              onChange={(e) => patchQuestion(current.code, index, { key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })}
                            />
                          </div>
                          <div className="md:col-span-2">
                            <label className="label text-xs" htmlFor={`q-type-${index}`}>Type</label>
                            <select id={`q-type-${index}`} className="input py-2" value={q.type} onChange={(e) => patchQuestion(current.code, index, { type: e.target.value as QuestionDef['type'] })}>
                              {QUESTION_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                            </select>
                          </div>
                          <div className="md:col-span-2">
                            <label className="label text-xs" htmlFor={`q-max-${index}`}>Max length</label>
                            <input id={`q-max-${index}`} type="number" min={1} className="input py-2" value={q.max_length ?? ''} onChange={(e) => patchQuestion(current.code, index, { max_length: numOrNull(e.target.value) ?? undefined })} />
                          </div>
                          <div className="flex items-end justify-between gap-2 md:col-span-1 md:flex-col md:items-end">
                            <label className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                              <input type="checkbox" className="h-4 w-4 accent-[#006A44]" checked={q.required} onChange={(e) => patchQuestion(current.code, index, { required: e.target.checked })} />
                              Req.
                            </label>
                            <button type="button" className="btn-danger btn-sm px-2 py-1" onClick={() => removeQuestion(current.code, index)} aria-label={`Remove question ${q.label}`}>
                              ×
                            </button>
                          </div>
                        </div>
                        <div className="mt-3 grid gap-3 md:grid-cols-2">
                          {q.type === 'select' && (
                            <div>
                              <label className="label text-xs" htmlFor={`q-options-${index}`}>Options (comma separated)</label>
                              <input
                                id={`q-options-${index}`}
                                className="input py-2"
                                value={(q.options ?? []).join(', ')}
                                onChange={(e) => patchQuestion(current.code, index, { options: e.target.value.split(',').map((o) => o.trim()).filter((o) => o.length > 0) })}
                              />
                            </div>
                          )}
                          <div className={q.type === 'select' ? '' : 'md:col-span-2'}>
                            <label className="label text-xs" htmlFor={`q-help-${index}`}>Help text (optional)</label>
                            <input id={`q-help-${index}`} className="input py-2" value={q.help ?? ''} onChange={(e) => patchQuestion(current.code, index, { help: e.target.value || undefined })} />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* ------------------------------------------------------------ Expiry */}
      {tab === 'expiry' && (
        <section className="card max-w-3xl">
          <div className="card-header">
            <div>
              <h2 className="card-title">Expiry and reminder settings</h2>
              <p className="text-xs text-muted">The scheduled Worker runs every hour. Repeated runs never duplicate a reminder or notification.</p>
            </div>
          </div>
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="exp-reminders">Reminder days before expiry (comma separated)</label>
              <input id="exp-reminders" className="input" value={expiry.reminderDays} onChange={(e) => setExpiry({ ...expiry, reminderDays: e.target.value })} placeholder="7, 2" />
              <p className="mt-1 text-xs text-muted">For example <span className="font-mono">7, 2</span> sends one reminder 7 days before expiry and one 2 days before. Enter values from 1 to 90.</p>
            </div>
            <div>
              <label className="label" htmlFor="exp-sync-attempts">Automatic role sync attempts</label>
              <input id="exp-sync-attempts" type="number" min={1} className="input" value={expiry.syncMax} onChange={(e) => setExpiry({ ...expiry, syncMax: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="exp-sync-retry">Retry delay after a failed sync (seconds)</label>
              <input id="exp-sync-retry" type="number" min={30} className="input" value={expiry.syncRetry} onChange={(e) => setExpiry({ ...expiry, syncRetry: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="exp-dm-attempts">Direct message attempts</label>
              <input id="exp-dm-attempts" type="number" min={1} className="input" value={expiry.dmMax} onChange={(e) => setExpiry({ ...expiry, dmMax: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="exp-info-days">Information request response window (days)</label>
              <input id="exp-info-days" type="number" min={1} className="input" value={expiry.infoDays} onChange={(e) => setExpiry({ ...expiry, infoDays: e.target.value })} />
            </div>
          </div>
          <div className="flex justify-end border-t border-line px-5 py-4">
            <button type="button" className="btn-primary" onClick={saveExpiry} disabled={busy !== null}>
              {busy === 'expiry' ? 'Saving…' : 'Save expiry settings'}
            </button>
          </div>
        </section>
      )}

      {/* ------------------------------------------------------------ Role mappings */}
      {tab === 'roles' && (
        <section className="card max-w-4xl">
          <div className="card-header">
            <div>
              <h2 className="card-title">Discord role mappings</h2>
              <p className="text-xs text-muted">Paste the Discord role ID for each status. Role IDs are numbers: in Discord, enable Developer Mode, then right-click a role and choose “Copy Role ID”.</p>
            </div>
          </div>
          <div className="divide-y divide-line">
            {data.role_mappings.map((m) => (
              <div key={m.key} className="grid gap-3 px-5 py-4 sm:grid-cols-[1fr_260px] sm:items-center">
                <div>
                  <p className="font-semibold text-ink">{m.label}</p>
                  <p className="text-xs text-muted">{m.description}</p>
                  <p className="mt-0.5 font-mono text-[10px] text-muted">mapping key: {m.key}</p>
                </div>
                <div>
                  <label className="sr-only" htmlFor={`role-${m.key}`}>{m.label} Discord role ID</label>
                  <input
                    id={`role-${m.key}`}
                    className="input font-mono text-sm"
                    inputMode="numeric"
                    placeholder="Not configured"
                    value={mappings[m.key] ?? ''}
                    onChange={(e) => setMappings((prev) => ({ ...prev, [m.key]: e.target.value.replace(/[^0-9]/g, '') }))}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-parchment/50 px-5 py-4">
            <label className="flex items-start gap-2.5 text-sm text-ink/85">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#006A44]" checked={resync} onChange={(e) => setResync(e.target.checked)} />
              <span>
                Re-sync Discord roles for all accounts after saving
                <span className="block text-xs text-muted">Adds missing roles, removes roles that no longer apply (including roles replaced by a new mapping) and updates the register sync status.</span>
              </span>
            </label>
            <button type="button" className="btn-primary" onClick={saveMappings} disabled={busy !== null}>
              {busy === 'roles' ? 'Saving…' : 'Save role mappings'}
            </button>
          </div>
        </section>
      )}

      {/* ------------------------------------------------------------ Integrations */}
      {tab === 'integrations' && integrations && (
        <section className="card max-w-4xl">
          <div className="card-header">
            <div>
              <h2 className="card-title">Discord and integrations</h2>
              <p className="text-xs text-muted">
                Save Discord settings here instead of Cloudflare environment variables and secrets. A value saved here is used first; an environment value is used when nothing is saved here. Secret values cannot be read back after saving.
              </p>
            </div>
          </div>
          <div className="space-y-5 p-5">
            <div className="flex flex-wrap gap-2">
              <span className={`badge ${integrations.discord_ready ? 'bg-royal-green text-white' : 'border border-royal-burgundy/25 bg-royal-burgundy-tint text-royal-burgundy'}`}>
                Discord sign-in: {integrations.discord_ready ? 'ready' : 'not ready'}
              </span>
              <span className={`badge ${integrations.bot_ready ? 'bg-royal-green text-white' : 'border border-royal-burgundy/25 bg-royal-burgundy-tint text-royal-burgundy'}`}>
                Bot role sync and direct messages: {integrations.bot_ready ? 'ready' : 'not ready'}
              </span>
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              <div>
                <label htmlFor="int-client-id" className="label">Discord Client ID (Application ID)</label>
                <input
                  id="int-client-id"
                  className="input font-mono text-sm"
                  value={integrationForm.clientId}
                  onChange={(e) => setIntegrationForm((prev) => ({ ...prev, clientId: e.target.value.trim() }))}
                  placeholder="e.g. 123456789012345678"
                />
                <div className="mt-1.5">
                  <SourceBadge source={integrations.fields.discord_client_id.source} />
                </div>
              </div>
              <div>
                <label htmlFor="int-guild-id" className="label">Discord Server (Guild) ID</label>
                <input
                  id="int-guild-id"
                  className="input font-mono text-sm"
                  inputMode="numeric"
                  value={integrationForm.guildId}
                  onChange={(e) => setIntegrationForm((prev) => ({ ...prev, guildId: e.target.value.replace(/[^0-9]/g, '') }))}
                  placeholder="e.g. 123456789012345678"
                />
                <div className="mt-1.5">
                  <SourceBadge source={integrations.fields.discord_guild_id.source} />
                </div>
              </div>
              <div>
                <label htmlFor="int-client-secret" className="label">Discord Client Secret</label>
                <input
                  id="int-client-secret"
                  type="password"
                  autoComplete="off"
                  className="input font-mono text-sm"
                  placeholder={secretPlaceholder(integrations.fields.discord_client_secret)}
                  value={integrationForm.clientSecret}
                  onChange={(e) => setIntegrationForm((prev) => ({ ...prev, clientSecret: e.target.value }))}
                />
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <SourceBadge source={integrations.fields.discord_client_secret.source} />
                  {integrations.fields.discord_client_secret.stored && (
                    <label className="flex items-center gap-1.5 text-xs text-ink/70">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[#006A44]"
                        checked={clearSecret.clientSecret}
                        onChange={(e) => setClearSecret((prev) => ({ ...prev, clientSecret: e.target.checked }))}
                      />
                      Remove saved value
                    </label>
                  )}
                </div>
              </div>
              <div>
                <label htmlFor="int-bot-token" className="label">Discord Bot Token</label>
                <input
                  id="int-bot-token"
                  type="password"
                  autoComplete="off"
                  className="input font-mono text-sm"
                  placeholder={secretPlaceholder(integrations.fields.discord_bot_token)}
                  value={integrationForm.botToken}
                  onChange={(e) => setIntegrationForm((prev) => ({ ...prev, botToken: e.target.value }))}
                />
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <SourceBadge source={integrations.fields.discord_bot_token.source} />
                  {integrations.fields.discord_bot_token.stored && (
                    <label className="flex items-center gap-1.5 text-xs text-ink/70">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[#006A44]"
                        checked={clearSecret.botToken}
                        onChange={(e) => setClearSecret((prev) => ({ ...prev, botToken: e.target.checked }))}
                      />
                      Remove saved value
                    </label>
                  )}
                </div>
              </div>
              <div className="md:col-span-2">
                <label htmlFor="int-king-id" className="label">King / Super Administrator Discord user ID</label>
                <input
                  id="int-king-id"
                  className="input font-mono text-sm"
                  inputMode="numeric"
                  value={integrationForm.kingId}
                  onChange={(e) => setIntegrationForm((prev) => ({ ...prev, kingId: e.target.value.replace(/[^0-9]/g, '') }))}
                  placeholder="Optional"
                />
                <p className="mt-1 text-xs text-muted">This account becomes King (level 4) when it signs in. If it is empty, the first account that signs in becomes King.</p>
                <div className="mt-1.5">
                  <SourceBadge source={integrations.fields.king_discord_id.source} />
                </div>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-parchment/50 px-5 py-4">
            <p className="max-w-md text-xs text-muted">
              Cloudflare account credentials are still needed outside the app, to deploy the Worker. Discord settings are kept in the portal database.
            </p>
            <button type="button" className="btn-primary" onClick={saveIntegrationSettings} disabled={busy !== null}>
              {busy === 'integrations' ? 'Saving…' : 'Save integration settings'}
            </button>
          </div>
        </section>
      )}

      {/* ------------------------------------------------------------ Audit log */}
      {tab === 'audit' && (
        <section className="card overflow-hidden">
          <div className="card-header">
            <div>
              <h2 className="card-title">Audit log</h2>
              <p className="text-xs text-muted">Latest 100 entries: logins, applications, decisions, settings changes, officer changes and Discord role changes.</p>
            </div>
          </div>
          {audit === null && <Spinner label="Loading audit log…" />}
          {audit && audit.length === 0 && <p className="px-5 py-5 text-sm text-muted">No audit entries yet.</p>}
          {audit && audit.length > 0 && (
            <div className="table-wrap">
              <table className="table-base">
                <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
                <tbody>
                  {audit.map((entry) => (
                    <tr key={entry.id}>
                      <td className="text-xs whitespace-nowrap text-muted">{formatDateTime(entry.created_at)}</td>
                      <td className="text-xs">
                        {entry.actor_name ?? 'System'}
                        {entry.actor_discord_id && <span className="block font-mono text-[10px] text-muted">{entry.actor_discord_id}</span>}
                      </td>
                      <td className="font-mono text-xs font-semibold text-royal-burgundy">{entry.action}</td>
                      <td className="text-xs text-muted">{entry.entity_type ?? '—'}<span className="block font-mono text-[10px]">{entry.entity_id ?? ''}</span></td>
                      <td className="max-w-xs text-xs break-all text-ink/70">{entry.details ? JSON.stringify(entry.details) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </AdminLayout>
  );
}
