import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AdminLayout } from '../../components/Layout';
import { EmptyState, ErrorBanner, SignInRequired, Spinner, StatusBadge } from '../../components/ui';
import { ApiError, api, downloadFile } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { LEVEL_LABELS, formatDate, formatDateTime } from '../../lib/format';

interface RegisterItem {
  user_id: string;
  internal_id: string;
  full_name: string | null;
  citizenship_status: string;
  citizenship_route: string | null;
  citizenship_route_name: string | null;
  residency_status: string;
  current_visa_number: string | null;
  current_visa_name: string | null;
  current_visa_expires_at: string | null;
  discord_sync_status: string;
  discord_sync_error: string | null;
  discord_synced_at: string | null;
  discord_user_id: string;
  discord_username: string;
  discord_display_name: string | null;
  role_level: number;
  minecraft_username: string | null;
  created_at: string;
  updated_at: string;
}

function AccessDenied() {
  return (
    <div className="card mx-auto max-w-lg p-8 text-center">
      <h2 className="font-display text-2xl font-bold text-royal-burgundy">Access restricted</h2>
      <p className="mt-2 text-sm text-muted">Officer permissions are required (level 2 or higher).</p>
      <Link to="/dashboard" className="btn-primary mt-5">Back to my dashboard</Link>
    </div>
  );
}

function RegisterList() {
  const navigate = useNavigate();
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<RegisterItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    setLoadingList(true);
    api<{ items: RegisterItem[] }>(`/api/admin/register${search ? `?search=${encodeURIComponent(search)}` : ''}`)
      .then((data) => {
        if (!cancelled) {
          setItems(data.items);
          setError(null);
        }
      })
      .catch(() => {
        if (!cancelled) setError('The immigration register could not be loaded.');
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });
    return () => {
      cancelled = true;
    };
  }, [search]);

  return (
    <>
      <div className="card mb-5 p-4 sm:p-5">
        <label htmlFor="register-search" className="sr-only">Search the immigration register</label>
        <input
          id="register-search"
          className="input"
          placeholder="Search by register ID, Minecraft username, full name, Discord username or Discord user ID"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
        />
      </div>
      {error && <div className="mb-4"><ErrorBanner message={error} /></div>}
      <div className="card overflow-hidden">
        <div className="card-header">
          <div>
            <h2 className="card-title">National Immigration Register</h2>
            <p className="text-xs text-muted">One permanent record per person. Showing up to 200 records{search ? ` matching “${search}”` : ''}.</p>
          </div>
          {loadingList && <span className="h-5 w-5 animate-spin rounded-full border-2 border-royal-green/25 border-t-royal-green" aria-label="Loading" />}
        </div>
        {!items && loadingList && <Spinner label="Loading register…" />}
        {items && items.length === 0 && (
          <div className="p-6">
            <EmptyState title="No register records found">Try another search term.</EmptyState>
          </div>
        )}
        {items && items.length > 0 && (
          <div className="table-wrap">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Register ID</th>
                  <th>Person</th>
                  <th>Discord</th>
                  <th>Citizenship</th>
                  <th>Residency</th>
                  <th>Current visa</th>
                  <th>Discord sync</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.user_id} className="cursor-pointer" onClick={() => navigate(`/admin/register/${item.user_id}`)}>
                    <td className="font-mono text-xs font-bold text-royal-burgundy">{item.internal_id}</td>
                    <td>
                      <p className="font-semibold text-ink">{item.minecraft_username ?? '—'}</p>
                      {item.full_name && <p className="text-xs text-muted">{item.full_name}</p>}
                    </td>
                    <td>
                      <p className="text-sm text-ink">@{item.discord_username}</p>
                      <p className="font-mono text-[11px] text-muted">{item.discord_user_id}</p>
                    </td>
                    <td>
                      {item.citizenship_status === 'citizen' ? (
                        <span className="badge bg-royal-burgundy text-white">Citizen</span>
                      ) : (
                        <span className="badge border border-line bg-parchment text-muted">None</span>
                      )}
                    </td>
                    <td>
                      {item.residency_status === 'permanent_resident' ? (
                        <span className="badge bg-royal-green text-white">Permanent Resident</span>
                      ) : (
                        <span className="badge border border-line bg-parchment text-muted">None</span>
                      )}
                    </td>
                    <td>
                      {item.current_visa_name ? (
                        <>
                          <p className="text-sm font-medium text-ink">{item.current_visa_name}</p>
                          <p className="text-xs text-muted">
                            <span className="font-mono">{item.current_visa_number}</span> · expires {formatDate(item.current_visa_expires_at)}
                          </p>
                        </>
                      ) : (
                        <span className="text-xs text-muted">—</span>
                      )}
                    </td>
                    <td>
                      <StatusBadge status={item.discord_sync_status} />
                    </td>
                    <td className="text-xs whitespace-nowrap text-muted">{formatDate(item.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

function RegisterDetail({ userId }: { userId: string }) {
  const { csrf } = useAuth();
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'green' | 'gold'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api<{ register: any; service_names: Record<string, string> }>(`/api/admin/register/${userId}`);
      setData(res.register);
      setError(null);
    } catch {
      setError('The register record could not be loaded.');
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) {
    return (
      <>
        <ErrorBanner message={error} />
        <Link to="/admin/register" className="btn-outline mt-4">Back to register</Link>
      </>
    );
  }
  if (!data) return <Spinner label="Loading register record…" />;

  const names: Record<string, string> = data.service_names ?? {};
  const record = data.record;
  const user = data.user;
  const profile = data.profile;
  const serviceName = (code: string) => names[code] ?? code;

  const retry = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await api<{ result: { status: string; error: string | null } }>(`/api/admin/users/${user.id}/retry-sync`, { method: 'POST', csrf });
      await load();
      if (res.result.status === 'done') setNotice({ tone: 'green', text: 'Discord roles were synced successfully.' });
      else setNotice({ tone: 'gold', text: `The sync is still not complete: ${res.result.error ?? res.result.status}` });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The sync could not be retried.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link to="/admin/register" className="btn-outline btn-sm">Back to register</Link>
        <Link to={`/admin/applications?search=${encodeURIComponent(profile?.minecraft_username ?? user.discord_user_id)}`} className="btn-ghost btn-sm">
          View applications
        </Link>
      </div>
      {notice && (
        <div className={`mb-4 rounded-lg border px-4 py-3 text-sm ${notice.tone === 'green' ? 'border-royal-green/25 bg-royal-green-tint text-royal-green-dark' : 'border-royal-gold/60 bg-royal-gold-tint text-ink/90'}`}>
          {notice.text}
        </div>
      )}

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <section className="card p-5">
          <p className="text-[11px] font-bold tracking-wider text-muted uppercase">Register record</p>
          <p className="mt-1 font-mono text-2xl font-bold text-royal-burgundy">{record?.internal_id ?? '—'}</p>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-muted">Minecraft username</dt><dd className="font-semibold text-ink">{profile?.minecraft_username ?? '—'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Full name</dt><dd className="text-right font-semibold text-ink">{profile?.full_name ?? record?.full_name ?? '—'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Discord</dt><dd className="text-right font-semibold text-ink">@{user.discord_username}<span className="block font-mono text-[11px] font-normal text-muted">{user.discord_user_id}</span></dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Permission level</dt><dd className="font-semibold text-ink">{user.role_level} · {LEVEL_LABELS[user.role_level]}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Registered</dt><dd className="text-ink">{formatDate(user.created_at)}</dd></div>
          </dl>
        </section>

        <section className="card p-5">
          <p className="text-[11px] font-bold tracking-wider text-muted uppercase">Immigration status</p>
          <div className="mt-2 space-y-3 text-sm">
            <div>
              <p className="font-semibold text-ink">Citizenship</p>
              {record?.citizenship_status === 'citizen' ? (
                <p className="text-ink/75">{serviceName(record.citizenship_route ?? '')} · granted {formatDate(record.citizenship_granted_at)}</p>
              ) : (
                <p className="text-muted">None</p>
              )}
            </div>
            <div>
              <p className="font-semibold text-ink">Permanent residency</p>
              {record?.residency_status === 'permanent_resident' ? (
                <p className="text-ink/75">Granted {formatDate(record.residency_granted_at)}</p>
              ) : (
                <p className="text-muted">None</p>
              )}
            </div>
            <div>
              <p className="font-semibold text-ink">Current visa</p>
              {record?.current_visa_id ? (
                <p className="text-ink/75">{data.visas.find((v: any) => v.id === record.current_visa_id)?.visa_number ?? 'See visa history'}</p>
              ) : (
                <p className="text-muted">None active</p>
              )}
            </div>
          </div>
        </section>

        <section className="card p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold tracking-wider text-muted uppercase">Discord sync</p>
            <StatusBadge status={record?.discord_sync_status ?? 'not_required'} />
          </div>
          {record?.discord_sync_error && <p className="mt-2 text-sm leading-snug text-royal-burgundy">{record.discord_sync_error}</p>}
          <p className="mt-2 text-xs text-muted">
            {record?.discord_synced_at ? `Last successful sync ${formatDateTime(record.discord_synced_at)}` : 'No successful sync recorded yet.'}
          </p>
          <p className="mt-3 text-xs text-muted">The register is the source of truth. Discord roles are copies of the status recorded here.</p>
          <button type="button" className="btn-outline btn-sm mt-3 w-full" disabled={busy} onClick={retry}>
            {busy ? 'Syncing…' : 'Retry Discord sync'}
          </button>
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="card-header"><h2 className="card-title">Visas and permits (history)</h2></div>
          <div className="table-wrap">
            <table className="table-base min-w-[560px]">
              <thead><tr><th>Number</th><th>Type</th><th>Status</th><th>Starts</th><th>Expires</th></tr></thead>
              <tbody>
                {data.visas.length === 0 && <tr><td colSpan={5} className="text-sm text-muted">No visas on record.</td></tr>}
                {data.visas.map((v: any) => (
                  <tr key={v.id}>
                    <td className="font-mono text-xs">{v.visa_number}</td>
                    <td>{serviceName(v.visa_type)}</td>
                    <td><StatusBadge status={v.status} /></td>
                    <td className="text-xs">{formatDate(v.starts_at)}</td>
                    <td className="text-xs">{formatDate(v.expires_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.permits.length > 0 && (
            <>
              <div className="card-header border-t"><h2 className="card-title">Work authorisations</h2></div>
              <div className="table-wrap">
                <table className="table-base min-w-[560px]">
                  <thead><tr><th>Permit number</th><th>Status</th><th>Starts</th><th>Expires</th></tr></thead>
                  <tbody>
                    {data.permits.map((p: any) => (
                      <tr key={p.id}>
                        <td className="font-mono text-xs">{p.permit_number}</td>
                        <td><StatusBadge status={p.status} /></td>
                        <td className="text-xs">{formatDate(p.starts_at)}</td>
                        <td className="text-xs">{formatDate(p.expires_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        <section className="card overflow-hidden">
          <div className="card-header"><h2 className="card-title">Residency records</h2></div>
          <div className="table-wrap">
            <table className="table-base min-w-[560px]">
              <thead><tr><th>Record number</th><th>Status</th><th>Granted</th><th>Review due</th></tr></thead>
              <tbody>
                {data.residencies.length === 0 && <tr><td colSpan={4} className="text-sm text-muted">No residency records.</td></tr>}
                {data.residencies.map((r: any) => (
                  <tr key={r.id}>
                    <td className="font-mono text-xs">{r.record_number}</td>
                    <td><StatusBadge status={r.status} /></td>
                    <td className="text-xs">{formatDate(r.granted_at)}</td>
                    <td className="text-xs">{r.review_due_at ? formatDate(r.review_due_at) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card-header border-t"><h2 className="card-title">Official documents</h2></div>
          <ul className="divide-y divide-line">
            {data.documents.length === 0 && <li className="px-5 py-3 text-sm text-muted">No documents issued.</li>}
            {data.documents.map((doc: any) => (
              <li key={doc.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <div>
                  <p className="text-sm font-semibold text-ink">{doc.title} <StatusBadge status={doc.status} /></p>
                  <p className="text-xs text-muted"><span className="font-mono">{doc.document_number}</span> · issued {formatDate(doc.issued_at)}{doc.expires_at ? ` · expires ${formatDate(doc.expires_at)}` : ''}</p>
                </div>
                <button
                  type="button"
                  className="btn-outline btn-sm"
                  onClick={() => downloadFile(`/api/documents/${doc.id}/download`, `${doc.document_number}.html`).catch(() => setError('The document could not be downloaded.'))}
                >
                  Download
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="card-header"><h2 className="card-title">Application history</h2></div>
          <div className="table-wrap">
            <table className="table-base min-w-[560px]">
              <thead><tr><th>Reference</th><th>Service</th><th>Status</th><th>Submitted</th><th>Decided</th></tr></thead>
              <tbody>
                {data.applications.length === 0 && <tr><td colSpan={5} className="text-sm text-muted">No applications.</td></tr>}
                {data.applications.map((a: any) => (
                  <tr key={a.id}>
                    <td><Link to={`/admin/applications/${a.id}`} className="font-mono text-xs font-bold text-royal-green hover:underline">{a.reference}</Link></td>
                    <td className="text-sm">{a.service_name}</td>
                    <td><StatusBadge status={a.status} /></td>
                    <td className="text-xs">{formatDate(a.submitted_at)}</td>
                    <td className="text-xs">{formatDate(a.decided_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="card-header"><h2 className="card-title">Discord sync jobs</h2></div>
          <ul className="divide-y divide-line">
            {data.syncJobs.length === 0 && <li className="px-5 py-3 text-sm text-muted">No sync jobs yet.</li>}
            {data.syncJobs.map((job: any) => (
              <li key={job.id} className="px-5 py-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">{job.kind === 'reconcile_roles' ? 'Role sync' : 'Direct message'}</span>
                  <StatusBadge status={job.status} />
                </div>
                <p className="mt-1 text-muted">{formatDateTime(job.created_at)} · attempts {job.attempts}/{job.max_attempts}</p>
                {job.last_error && <p className="mt-1 leading-snug text-royal-burgundy">{job.last_error}</p>}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

export default function AdminRegister() {
  const { userId } = useParams();
  const { me, loading, refresh, isOfficer } = useAuth();

  if (loading) return <Spinner />;
  if (!me?.authenticated) return <div className="container-page py-12"><SignInRequired message="Sign in with Discord to open the officer area." /></div>;
  if (!isOfficer) return <AdminLayout title="Immigration Register"><AccessDenied /></AdminLayout>;
  void refresh;

  return <AdminLayout title={userId ? 'Register record' : 'Immigration Register'}>{userId ? <RegisterDetail userId={userId} /> : <RegisterList />}</AdminLayout>;
}
