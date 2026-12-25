import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminLayout } from '../../components/Layout';
import { ErrorBanner, SignInRequired, Spinner, StatusBadge } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatDateTime } from '../../lib/format';

interface Stats {
  totals: {
    citizens: number;
    permanent_residents: number;
    active_visa_holders: number;
    expiring_soon: number;
    awaiting_review: number;
    approved_applications: number;
    rejected_applications: number;
    expired_visas: number;
    withdrawn_applications: number;
    draft_applications: number;
    valid_documents: number;
  };
  by_status: { status: string; count: number }[];
  by_category: { service_type: string; service_name: string; service_category: string; total: number; approved: number; rejected: number; pending: number }[];
  citizenship_by_route: { citizenship_route: string | null; count: number }[];
  trends: { month: string; submitted: number; approved: number; rejected: number }[];
  generated_at: string;
}

function monthLabel(month: string): string {
  const [year, m] = month.split('-').map(Number);
  return new Date(Date.UTC(year, m - 1, 1)).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
}

export default function AdminStatistics() {
  const { me, loading, isOfficer } = useAuth();
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (loading || !me?.authenticated || !isOfficer) return;
    api<Stats>('/api/admin/stats')
      .then(setStats)
      .catch(() => setError('Statistics could not be loaded.'));
  }, [loading, me?.authenticated, isOfficer]);

  if (loading) return <Spinner />;
  if (!me?.authenticated) return <div className="container-page py-12"><SignInRequired message="Sign in with Discord to open the officer area." /></div>;
  if (!isOfficer) {
    return (
      <AdminLayout title="Statistics">
        <div className="card mx-auto max-w-lg p-8 text-center">
          <h2 className="font-display text-2xl font-bold text-royal-burgundy">Access restricted</h2>
          <p className="mt-2 text-sm text-muted">Officer permissions are required (level 2 or higher).</p>
          <Link to="/dashboard" className="btn-primary mt-5">Back to my dashboard</Link>
        </div>
      </AdminLayout>
    );
  }
  if (error) return <AdminLayout title="Statistics"><ErrorBanner message={error} /></AdminLayout>;
  if (!stats) return <AdminLayout title="Statistics"><Spinner label="Calculating statistics…" /></AdminLayout>;

  const t = stats.totals;
  const kpis: { label: string; value: number; hint: string; tone: string }[] = [
    { label: 'Citizens', value: t.citizens, hint: 'Permanent citizenship records', tone: 'bg-royal-burgundy' },
    { label: 'Permanent residents', value: t.permanent_residents, hint: 'Active residency status', tone: 'bg-royal-green' },
    { label: 'Active visa holders', value: t.active_visa_holders, hint: `${t.expiring_soon} expire within 7 days`, tone: 'bg-royal-gold' },
    { label: 'Awaiting review', value: t.awaiting_review, hint: 'Submitted, under review or waiting for info', tone: 'bg-royal-gold' },
    { label: 'Approved applications', value: t.approved_applications, hint: 'All time', tone: 'bg-royal-green' },
    { label: 'Rejected applications', value: t.rejected_applications, hint: 'All time', tone: 'bg-royal-burgundy' },
    { label: 'Expired visas', value: t.expired_visas, hint: 'No longer valid', tone: 'bg-royal-green' },
    { label: 'Valid documents', value: t.valid_documents, hint: 'Certificates, visas and permits in good standing', tone: 'bg-royal-gold' },
  ];

  const maxTrend = Math.max(1, ...stats.trends.flatMap((row) => [row.submitted, row.approved, row.rejected]));
  const maxCategory = Math.max(1, ...stats.by_category.map((row) => row.total));

  return (
    <AdminLayout title="Statistics">
      <p className="mb-4 text-xs text-muted">Generated {formatDateTime(stats.generated_at)} · aggregate figures only, no applicant personal data.</p>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="card overflow-hidden">
            <div className={`h-1 ${kpi.tone}`} />
            <div className="p-5">
              <p className="text-[11px] font-bold tracking-wider text-muted uppercase">{kpi.label}</p>
              <p className="mt-1 font-display text-4xl font-bold text-royal-burgundy">{kpi.value}</p>
              <p className="mt-1 text-xs text-muted">{kpi.hint}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Applications over the last 12 months</h2>
              <p className="text-xs text-muted">Submitted, approved and rejected applications per month</p>
            </div>
            <div className="flex flex-wrap gap-3 text-xs text-muted">
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-royal-green" /> Submitted</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-royal-gold" /> Approved</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-royal-burgundy" /> Rejected</span>
            </div>
          </div>
          <div className="p-5">
            <div className="flex h-56 items-end gap-2 sm:gap-3" role="img" aria-label="Bar chart of applications per month">
              {stats.trends.map((row) => (
                <div key={row.month} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                  <div className="flex h-44 w-full items-end justify-center gap-0.5">
                    <div className="w-1/3 rounded-t bg-royal-green/90" style={{ height: `${(row.submitted / maxTrend) * 100}%` }} title={`${row.month}: ${row.submitted} submitted`} />
                    <div className="w-1/3 rounded-t bg-royal-gold" style={{ height: `${(row.approved / maxTrend) * 100}%` }} title={`${row.month}: ${row.approved} approved`} />
                    <div className="w-1/3 rounded-t bg-royal-burgundy/90" style={{ height: `${(row.rejected / maxTrend) * 100}%` }} title={`${row.month}: ${row.rejected} rejected`} />
                  </div>
                  <span className="text-[10px] font-semibold text-muted">{monthLabel(row.month)}</span>
                  <span className="text-[10px] text-muted">{row.month.slice(2, 4)}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <h2 className="card-title">Applications by status</h2>
          </div>
          <ul className="divide-y divide-line">
            {stats.by_status.map((row) => (
              <li key={row.status} className="flex items-center justify-between gap-3 px-5 py-3">
                <StatusBadge status={row.status} />
                <span className="font-display text-lg font-bold text-ink">{row.count}</span>
              </li>
            ))}
            {t.draft_applications > 0 && (
              <li className="flex items-center justify-between gap-3 px-5 py-3">
                <span className="text-sm text-muted">Drafts in progress (private to applicants)</span>
                <span className="font-display text-lg font-bold text-ink">{t.draft_applications}</span>
              </li>
            )}
            {t.withdrawn_applications > 0 && (
              <li className="flex items-center justify-between gap-3 px-5 py-3">
                <StatusBadge status="withdrawn" />
                <span className="font-display text-lg font-bold text-ink">{t.withdrawn_applications}</span>
              </li>
            )}
          </ul>
        </section>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <section className="card overflow-hidden">
          <div className="card-header">
            <h2 className="card-title">Applications by service</h2>
          </div>
          <div className="table-wrap">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Service</th>
                  <th>Total</th>
                  <th>Pending</th>
                  <th>Approved</th>
                  <th>Rejected</th>
                  <th>Share</th>
                </tr>
              </thead>
              <tbody>
                {stats.by_category.map((row) => (
                  <tr key={row.service_type}>
                    <td>
                      <p className="font-semibold text-ink">{row.service_name}</p>
                      <p className="text-xs text-muted capitalize">{row.service_category}</p>
                    </td>
                    <td className="font-semibold">{row.total}</td>
                    <td>{row.pending}</td>
                    <td className="text-royal-green-dark">{row.approved}</td>
                    <td className="text-royal-burgundy">{row.rejected}</td>
                    <td className="w-40">
                      <div className="h-2 w-full rounded-full bg-parchment">
                        <div className="h-2 rounded-full bg-royal-green" style={{ width: `${(row.total / maxCategory) * 100}%` }} />
                      </div>
                    </td>
                  </tr>
                ))}
                {stats.by_category.length === 0 && (
                  <tr><td colSpan={6} className="text-sm text-muted">No applications have been submitted yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <h2 className="card-title">Citizenship by route</h2>
          </div>
          <ul className="divide-y divide-line">
            {stats.citizenship_by_route.length === 0 && <li className="px-5 py-4 text-sm text-muted">No citizens recorded yet.</li>}
            {stats.citizenship_by_route.map((row) => (
              <li key={row.citizenship_route ?? 'unknown'} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                <span className="capitalize text-ink/80">{(row.citizenship_route ?? 'Unknown').replaceAll('_', ' ')}</span>
                <span className="font-display text-lg font-bold text-royal-burgundy">{row.count}</span>
              </li>
            ))}
          </ul>
          <div className="border-t border-line bg-parchment/50 px-5 py-3 text-xs text-muted">
            These figures come from the National Immigration Register and application records. They never include names, Discord accounts or Minecraft usernames.
          </div>
        </section>
      </div>
    </AdminLayout>
  );
}
