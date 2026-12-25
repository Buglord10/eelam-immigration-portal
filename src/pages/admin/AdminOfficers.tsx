import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminLayout } from '../../components/Layout';
import { ErrorBanner, LevelBadge, SignInRequired, Spinner } from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatDate, formatDateTime } from '../../lib/format';

interface OfficerRow {
  id: string;
  discord_user_id: string;
  discord_username: string;
  discord_display_name: string | null;
  role_level: number;
  minecraft_username: string | null;
  title: string | null;
  officer_active: number | null;
  granted_at: string | null;
}

interface Candidate {
  id: string;
  discord_user_id: string;
  discord_username: string;
  discord_display_name: string | null;
  minecraft_username: string | null;
  full_name: string | null;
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

export default function AdminOfficers() {
  const { me, loading, csrf, refresh, isSenior, isKing } = useAuth();
  const [officers, setOfficers] = useState<OfficerRow[] | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [search, setSearch] = useState('');
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [error, setError] = useState<{ message: string; details?: unknown } | null>(null);
  const [notice, setNotice] = useState<{ tone: 'green' | 'gold'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [levels, setLevels] = useState<Record<string, string>>({});
  const [candidateLevel, setCandidateLevel] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const [officerRes, auditRes] = await Promise.all([
        api<{ officers: OfficerRow[]; candidates: Candidate[] }>(`/api/admin/officers${search.trim().length >= 2 ? `?search=${encodeURIComponent(search.trim())}` : ''}`),
        api<{ items: AuditRow[] }>('/api/admin/audit?limit=25'),
      ]);
      setOfficers(officerRes.officers);
      setCandidates(officerRes.candidates);
      setAudit(auditRes.items);
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) await refresh();
      else setError({ message: 'Officer records could not be loaded.' });
    }
  }, [search, refresh]);

  useEffect(() => {
    if (loading || !me?.authenticated || !isSenior) return;
    const timer = window.setTimeout(() => void load(), search.trim().length >= 2 ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [loading, me?.authenticated, isSenior, search, load]);

  if (loading) return <Spinner />;
  if (!me?.authenticated) return <div className="container-page py-12"><SignInRequired message="Sign in with Discord to open the officer area." /></div>;
  if (!isSenior) {
    return (
      <AdminLayout title="Officers">
        <div className="card mx-auto max-w-lg p-8 text-center">
          <h2 className="font-display text-2xl font-bold text-royal-burgundy">Access restricted</h2>
          <p className="mt-2 text-sm text-muted">Managing officers needs a Senior Immigration Officer (level 3) or the King (level 4).</p>
          <Link to="/admin" className="btn-primary mt-5">Back to applications</Link>
        </div>
      </AdminLayout>
    );
  }

  const maxGrantable = isKing ? 4 : 3;

  const changeLevel = async (userId: string, level: number) => {
    setBusy(userId);
    setError(null);
    setNotice(null);
    try {
      const res = await api<{ discord_sync: { status: string; error: string | null } | null }>('/api/admin/officers', {
        method: 'POST',
        csrf,
        body: { user_id: userId, level },
      });
      await load();
      if (res.discord_sync && res.discord_sync.status !== 'done') {
        setNotice({ tone: 'gold', text: `Permission level changed to ${level}. The Discord role sync did not finish (${res.discord_sync.error ?? res.discord_sync.status}). Retry it from the register record.` });
      } else {
        setNotice({ tone: 'green', text: `Permission level changed to ${level}.${res.discord_sync ? ' The Discord role was updated.' : ''}` });
      }
    } catch (err) {
      if (err instanceof ApiError) setError({ message: err.message, details: err.details });
      else setError({ message: 'The permission level could not be changed.' });
    } finally {
      setBusy(null);
    }
  };

  const appoint = async (candidate: Candidate) => {
    const level = parseInt(candidateLevel[candidate.id] ?? '2', 10);
    await changeLevel(candidate.id, level);
    setSearch('');
  };

  const selfId = me.user?.id;

  return (
    <AdminLayout title="Officers and permissions">
      {notice && (
        <div className={`mb-4 rounded-lg border px-4 py-3 text-sm ${notice.tone === 'green' ? 'border-royal-green/25 bg-royal-green-tint text-royal-green-dark' : 'border-royal-gold/60 bg-royal-gold-tint text-ink/90'}`}>
          {notice.text}
        </div>
      )}
      {error && <div className="mb-4"><ErrorBanner message={error.message} details={error.details} /></div>}

      <div className="mb-6 grid gap-4 rounded-xl border border-royal-gold/60 bg-royal-gold-tint p-5 text-sm text-ink/85 md:grid-cols-4">
        <div><p className="font-semibold">Level 1 · Applicant</p><p className="mt-1 text-xs">Own applications only.</p></div>
        <div><p className="font-semibold">Level 2 · Immigration Officer</p><p className="mt-1 text-xs">Review and decide standard applications; manage the register.</p></div>
        <div><p className="font-semibold">Level 3 · Senior Immigration Officer</p><p className="mt-1 text-xs">Decide sensitive applications; manage officers; view the audit log.</p></div>
        <div><p className="font-semibold">Level 4 · King / Super Administrator</p><p className="mt-1 text-xs">Full control: settings, role mappings and permissions.</p></div>
      </div>

      <section className="card mb-6 overflow-hidden">
        <div className="card-header">
          <div>
            <h2 className="card-title">Officers</h2>
            <p className="text-xs text-muted">Everyone with permission level 2 or higher. You cannot change your own level{isKing ? '' : ', and only the King can manage level 4 accounts'}.</p>
          </div>
        </div>
        {!officers && <Spinner label="Loading officers…" />}
        {officers && (
          <div className="table-wrap">
            <table className="table-base">
              <thead>
                <tr><th>Official</th><th>Discord</th><th>Permission</th><th>Appointed</th><th className="text-right">Change level</th></tr>
              </thead>
              <tbody>
                {officers.map((officer) => {
                  const isSelf = officer.id === selfId;
                  const locked = isSelf || (!isKing && officer.role_level >= 4);
                  const selected = levels[officer.id] ?? String(officer.role_level);
                  return (
                    <tr key={officer.id}>
                      <td>
                        <p className="font-semibold text-ink">{officer.discord_display_name ?? officer.discord_username}</p>
                        <p className="text-xs text-muted">{officer.minecraft_username ?? 'No Minecraft username'}{officer.title ? ` · ${officer.title}` : ''}</p>
                      </td>
                      <td>
                        <p className="text-sm">@{officer.discord_username}</p>
                        <p className="font-mono text-[11px] text-muted">{officer.discord_user_id}</p>
                      </td>
                      <td><LevelBadge level={officer.role_level} /></td>
                      <td className="text-xs text-muted">{officer.granted_at ? formatDate(officer.granted_at) : '—'}</td>
                      <td>
                        <div className="flex items-center justify-end gap-2">
                          <select
                            aria-label={`New level for ${officer.discord_username}`}
                            className="input w-28 py-1.5 text-xs"
                            value={selected}
                            disabled={locked || busy !== null}
                            onChange={(e) => setLevels((prev) => ({ ...prev, [officer.id]: e.target.value }))}
                          >
                            {Array.from({ length: maxGrantable }, (_, i) => i + 1).map((level) => (
                              <option key={level} value={level}>{level === 1 ? '1 · Remove' : `${level} · ${level === 2 ? 'Officer' : level === 3 ? 'Senior' : 'King'}`}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn-outline btn-sm"
                            disabled={locked || busy !== null || Number(selected) === officer.role_level}
                            onClick={() => changeLevel(officer.id, Number(selected))}
                          >
                            {busy === officer.id ? 'Saving…' : 'Apply'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card mb-6">
        <div className="card-header">
          <div>
            <h2 className="card-title">Appoint an applicant</h2>
            <p className="text-xs text-muted">Search by Discord username, Discord user ID, Minecraft username or full name. The applicant must have signed in at least once.</p>
          </div>
        </div>
        <div className="p-5">
          <label htmlFor="candidate-search" className="sr-only">Search applicants</label>
          <input
            id="candidate-search"
            className="input"
            placeholder="Search applicants (at least 2 characters)…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search.trim().length >= 2 && (
            <ul className="mt-3 divide-y divide-line rounded-lg border border-line">
              {candidates.length === 0 && <li className="px-4 py-3 text-sm text-muted">No applicant accounts match “{search.trim()}”.</li>}
              {candidates.map((candidate) => (
                <li key={candidate.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">{candidate.discord_display_name ?? candidate.discord_username}</p>
                    <p className="text-xs text-muted">
                      @{candidate.discord_username} · <span className="font-mono">{candidate.discord_user_id}</span>
                      {candidate.minecraft_username ? ` · ${candidate.minecraft_username}` : ''}
                      {candidate.full_name ? ` · ${candidate.full_name}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Appointment level for ${candidate.discord_username}`}
                      className="input w-36 py-1.5 text-xs"
                      value={candidateLevel[candidate.id] ?? '2'}
                      onChange={(e) => setCandidateLevel((prev) => ({ ...prev, [candidate.id]: e.target.value }))}
                    >
                      <option value="2">2 · Immigration Officer</option>
                      <option value="3">3 · Senior Officer</option>
                    </select>
                    <button type="button" className="btn-primary btn-sm" disabled={busy !== null} onClick={() => appoint(candidate)}>
                      {busy === candidate.id ? 'Appointing…' : 'Appoint'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="card overflow-hidden">
        <div className="card-header">
          <div>
            <h2 className="card-title">Recent audit activity</h2>
            <p className="text-xs text-muted">Latest 25 entries from the audit log</p>
          </div>
        </div>
        <ul className="divide-y divide-line">
          {audit.length === 0 && <li className="px-5 py-4 text-sm text-muted">No audit entries yet.</li>}
          {audit.map((entry) => (
            <li key={entry.id} className="px-5 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono text-xs font-semibold text-royal-burgundy">{entry.action}</p>
                <span className="text-xs text-muted">{formatDateTime(entry.created_at)}</span>
              </div>
              <p className="mt-0.5 text-xs text-muted">
                {entry.actor_name ? `by ${entry.actor_name}` : 'System'}
                {entry.actor_discord_id ? ` (${entry.actor_discord_id})` : ''}
                {entry.entity_type ? ` · ${entry.entity_type} ${entry.entity_id ?? ''}` : ''}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </AdminLayout>
  );
}
