import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../../components/Layout';
import { EmptyState, ErrorBanner, SignInRequired, Spinner, StatusBadge } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatDate, relativeTime } from '../../lib/format';
import type { AdminApplicationItem, PublicConfig } from '../../lib/types';

interface ListResponse {
  items: AdminApplicationItem[];
  total: number;
  page: number;
  pages: number;
  limit: number;
}

const STATUS_OPTIONS = [
  ['', 'All statuses'],
  ['submitted', 'Submitted'],
  ['under_review', 'Under Review'],
  ['additional_info_required', 'Additional Information Required'],
  ['approved', 'Approved'],
  ['rejected', 'Rejected'],
  ['withdrawn', 'Withdrawn'],
];

export default function AdminApplications() {
  const { me, loading, refresh, isOfficer } = useAuth();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<ListResponse | null>(null);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState(params.get('search') ?? '');
  const [loadingList, setLoadingList] = useState(true);

  const search = params.get('search') ?? '';
  const type = params.get('type') ?? '';
  const status = params.get('status') ?? '';
  const sort = params.get('sort') ?? 'submitted_desc';
  const page = parseInt(params.get('page') ?? '1', 10) || 1;

  const update = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!('page' in changes)) next.delete('page');
    setParams(next, { replace: true });
  };

  // Debounce typing into the search box.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (searchInput.trim() !== search) update({ search: searchInput.trim() });
    }, 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  const load = useCallback(async () => {
    setLoadingList(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: '20', sort });
      if (search) qs.set('search', search);
      if (type) qs.set('type', type);
      if (status) qs.set('status', status);
      const [list, cfg] = await Promise.all([
        api<ListResponse>(`/api/admin/applications?${qs.toString()}`),
        config ? Promise.resolve(config) : api<PublicConfig>('/api/public/config').catch(() => null),
      ]);
      setData(list);
      if (cfg) setConfig(cfg);
      setError(null);
    } catch (err) {
      if (err instanceof Error && 'status' in err && (err as { status: number }).status === 401) await refresh();
      else setError('Applications could not be loaded. Please try again.');
    } finally {
      setLoadingList(false);
    }
  }, [page, search, type, status, sort, config, refresh]);

  useEffect(() => {
    if (!loading && me?.authenticated && isOfficer) void load();
  }, [loading, me?.authenticated, isOfficer, load]);

  if (loading) return <Spinner />;
  if (!me?.authenticated) return <div className="container-page py-12"><SignInRequired message="Sign in with Discord to open the officer area." /></div>;
  if (!isOfficer) {
    return (
      <AdminLayout title="Applications">
        <div className="card mx-auto max-w-lg p-8 text-center">
          <h2 className="font-display text-2xl font-bold text-royal-burgundy">Access restricted</h2>
          <p className="mt-2 text-sm text-muted">The officer area is only available to users with officer permissions (level 2 or higher).</p>
          <Link to="/dashboard" className="btn-primary mt-5">Back to my dashboard</Link>
        </div>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout title="Application management">
      <div className="card mb-5 p-4 sm:p-5">
        <div className="grid gap-3 lg:grid-cols-[1.6fr_1fr_1fr_1fr]">
          <div className="relative">
            <label htmlFor="search" className="sr-only">Search applications</label>
            <svg viewBox="0 0 24 24" className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
            </svg>
            <input
              id="search"
              className="input pl-9"
              placeholder="Search name, Minecraft username, Discord ID or reference"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>
          <select aria-label="Filter by service" className="input" value={type} onChange={(e) => update({ type: e.target.value })}>
            <option value="">All services</option>
            {(config?.services ?? []).map((s) => (
              <option key={s.code} value={s.code}>{s.name}</option>
            ))}
          </select>
          <select aria-label="Filter by status" className="input" value={status} onChange={(e) => update({ status: e.target.value })}>
            {STATUS_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          <select aria-label="Sort order" className="input" value={sort} onChange={(e) => update({ sort: e.target.value })}>
            <option value="submitted_desc">Newest submitted first</option>
            <option value="submitted_asc">Oldest submitted first</option>
            <option value="updated_desc">Recently updated first</option>
            <option value="created_asc">Oldest created first</option>
          </select>
        </div>
      </div>

      {error && <div className="mb-4"><ErrorBanner message={error} /></div>}

      <div className="card overflow-hidden">
        <div className="card-header">
          <div>
            <h2 className="card-title">Applications</h2>
            <p className="text-xs text-muted">
              {data ? `${data.total} application${data.total === 1 ? '' : 's'} · drafts are private and never shown here` : 'Loading…'}
            </p>
          </div>
          {loadingList && <span className="h-5 w-5 animate-spin rounded-full border-2 border-royal-green/25 border-t-royal-green" aria-label="Loading" />}
        </div>

        {!data && loadingList && <Spinner label="Loading applications…" />}
        {data && data.items.length === 0 && (
          <div className="p-6">
            <EmptyState title="No applications match these filters">Try a different search term, service or status.</EmptyState>
          </div>
        )}
        {data && data.items.length > 0 && (
          <div className="table-wrap">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Applicant</th>
                  <th>Service</th>
                  <th>Status</th>
                  <th>Submitted</th>
                  <th>Decision</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <Link to={`/admin/applications/${item.id}`} className="font-mono text-xs font-bold text-royal-green hover:underline">
                        {item.reference}
                      </Link>
                    </td>
                    <td>
                      <p className="font-semibold text-ink">{item.applicant.minecraft_username ?? '—'}</p>
                      {item.applicant.full_name && <p className="text-xs text-muted">{item.applicant.full_name}</p>}
                      <p className="text-xs text-muted">@{item.applicant.discord_username}</p>
                      <p className="font-mono text-[11px] text-muted">{item.applicant.discord_user_id}</p>
                    </td>
                    <td>
                      <p className="font-medium text-ink">{item.service_name}</p>
                      <p className="text-xs text-muted capitalize">{item.service_category}</p>
                    </td>
                    <td>
                      <StatusBadge status={item.status} />
                    </td>
                    <td className="whitespace-nowrap text-xs text-ink/80">
                      {item.submitted_at ? (
                        <>
                          {formatDate(item.submitted_at)}
                          <span className="block text-muted">{relativeTime(item.submitted_at)}</span>
                        </>
                      ) : (
                        <span className="text-muted">Not submitted</span>
                      )}
                    </td>
                    <td>
                      {item.decidable ? (
                        <span className="badge border border-royal-green/25 bg-royal-green-tint text-royal-green-dark">You can decide</span>
                      ) : item.sensitive ? (
                        <span className="badge border border-royal-gold/60 bg-royal-gold-tint text-royal-gold-dark">Senior officer</span>
                      ) : (
                        <span className="text-xs text-muted">—</span>
                      )}
                    </td>
                    <td className="text-right">
                      <Link to={`/admin/applications/${item.id}`} className="btn-outline btn-sm">
                        {item.decidable ? 'Review' : 'Open'}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data && data.pages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3 text-sm">
            <span className="text-muted">
              Page {data.page} of {data.pages}
            </span>
            <div className="flex gap-2">
              <button type="button" className="btn-outline btn-sm" disabled={data.page <= 1} onClick={() => update({ page: String(data.page - 1) })}>
                Previous
              </button>
              <button type="button" className="btn-outline btn-sm" disabled={data.page >= data.pages} onClick={() => update({ page: String(data.page + 1) })}>
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
