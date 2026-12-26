import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { CATEGORY_LABELS, CATEGORY_ORDER, serviceAuthority } from '../lib/format';
import { ErrorBanner, InfoNote, PageHeader, SignInRequired, Spinner, StatusBadge } from '../components/ui';
import { ApiError, api } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { ApplicationSummary, DashboardData, PublicConfig, ServiceDef } from '../lib/types';

const OPEN = ['draft', 'submitted', 'under_review', 'additional_info_required'];

export default function Apply() {
  const { me, loading, csrf, refresh } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const requested = params.get('service');
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [applications, setApplications] = useState<ApplicationSummary[]>([]);
  const [error, setError] = useState<{ message: string; details?: unknown } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [dataLoading, setDataLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const [cfg, dash, apps] = await Promise.all([
        api<PublicConfig>('/api/public/config'),
        api<DashboardData>('/api/me/dashboard'),
        api<{ applications: ApplicationSummary[] }>('/api/me/applications'),
      ]);
      setConfig(cfg);
      setDashboard(dash);
      setApplications(apps.applications);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) await refresh();
      else setError({ message: 'The list of services could not be loaded. Please try again.' });
    } finally {
      setDataLoading(false);
    }
  }, [refresh]);

  useEffect(() => {
    if (!loading && me?.authenticated) void load();
  }, [loading, me?.authenticated, load]);

  if (loading) return <Spinner label="Loading services…" />;
  if (!me?.authenticated) return <div className="container-page py-12"><SignInRequired message="Sign in with Discord to start an application." /></div>;
  if (me.profile && !me.profile.onboarding_complete) return <Navigate to="/onboarding" replace />;

  const token = csrf ?? dashboard?.csrf_token ?? null;

  const start = async (service: ServiceDef, renewalOf?: string) => {
    setBusy(service.code + (renewalOf ?? ''));
    setError(null);
    try {
      const detail = await api<{ application: { id: string } }>('/api/me/applications', {
        method: 'POST',
        csrf: token,
        body: { service_type: service.code, renewal_of_application_id: renewalOf ?? null },
      });
      navigate(`/applications/${detail.application.id}`);
    } catch (err) {
      if (err instanceof ApiError) setError({ message: err.message, details: err.details });
      else setError({ message: 'The application could not be started.' });
      await load();
    } finally {
      setBusy(null);
    }
  };

  const services = config?.services ?? [];
  const record = dashboard?.record;
  const currentVisaType = dashboard?.current_visa?.visa_type;
  const selected = requested ? services.find((s) => s.code === requested) : undefined;
  const orderedCategories = selected ? [selected.category, ...CATEGORY_ORDER.filter((c) => c !== selected.category)] : CATEGORY_ORDER;

  return (
    <div className="container-page py-10">
      <PageHeader
        kicker="Apply"
        title="Choose a service"
        description="Apply for any public service of the Kingdom of Eelam: civil registry, business, land, health, education, transport, and immigration. Each service has its own questions and requirements. Your answers are saved when you press “Save draft”, so you can finish later."
        actions={
          <Link to="/dashboard" className="btn-outline btn-sm">
            Back to dashboard
          </Link>
        }
      />

      {error && (
        <div className="mb-6">
          <ErrorBanner message={error.message} details={error.details} />
        </div>
      )}

      {selected && (
        <div className="mb-6">
          <InfoNote>
            Selected service: <strong>{selected.name}</strong> ({serviceAuthority(selected)}). It is shown first below.
          </InfoNote>
        </div>
      )}

      {dataLoading && <Spinner label="Loading services…" />}

      {!dataLoading && (
        <div className="space-y-9">
          {orderedCategories.map((category) => {
            const group = services.filter((s) => s.category === category);
            if (group.length === 0) return null;
            return (
              <section key={category}>
                <div className="mb-4 flex items-center gap-3">
                  <h2 className="font-display text-2xl font-bold text-royal-burgundy">{CATEGORY_LABELS[category]}</h2>
                  <span className="h-px flex-1 bg-line" />
                </div>
                <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                  {group.map((service) => {
                    const openApp = applications.find((a) => a.service_type === service.code && OPEN.includes(a.status));
                    const renewable = applications.filter((a) => a.service_type === service.code && a.can_renew);
                    const isCitizen = record?.citizenship_status === 'citizen';
                    const isResident = record?.residency_status === 'permanent_resident';
                    const blockedByCitizenship = isCitizen && (service.category === 'visa' || service.category === 'residency');
                    const blockedByResidency = service.category === 'residency' && isResident;
                    const blockedByActiveVisa = service.category === 'visa' && currentVisaType === service.code;
                    const alreadyCitizen = service.category === 'citizenship' && isCitizen;
                    const canStart = !blockedByCitizenship && !blockedByResidency && !blockedByActiveVisa && !alreadyCitizen && !openApp;
                    const latestRenewable = renewable[0];

                    return (
                      <article key={service.code} id={`service-${service.code}`} className={`card flex h-full flex-col p-5 ${selected?.code === service.code ? 'ring-2 ring-royal-gold' : ''}`}>
                        <p className="text-[11px] font-bold tracking-wider text-royal-green uppercase">{serviceAuthority(service)}</p>
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="font-display text-lg leading-tight font-bold text-royal-green">{service.name}</h3>
                          {service.validity_days && service.category !== 'citizenship' && service.category !== 'residency' && (
                            <span className="badge shrink-0 border border-royal-gold/60 bg-royal-gold-tint text-ink/85">{service.validity_days} days</span>
                          )}
                        </div>
                        <p className="mt-2 flex-1 text-sm leading-relaxed text-ink/75">{service.description}</p>

                        {service.eligibility.length > 0 && (
                          <div className="mt-4">
                            <p className="text-[11px] font-bold tracking-wider text-royal-green uppercase">Requirements</p>
                            <ul className="mt-1.5 space-y-1 text-sm text-ink/75">
                              {service.eligibility.map((item) => (
                                <li key={item} className="flex gap-2">
                                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-royal-gold" aria-hidden="true" />
                                  {item}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <div className="mt-5 space-y-2 border-t border-line pt-4">
                          {openApp && (
                            <div className="space-y-2">
                              <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
                                Open application <span className="font-mono font-semibold text-ink">{openApp.reference}</span>
                                <StatusBadge status={openApp.status} />
                              </p>
                              <Link to={`/applications/${openApp.id}`} className="btn-primary btn-sm w-full">
                                Continue application
                              </Link>
                            </div>
                          )}

                          {!openApp && latestRenewable && (
                            <button type="button" className="btn-gold btn-sm w-full" disabled={busy !== null} onClick={() => start(service, latestRenewable.id)}>
                              {busy === service.code + latestRenewable.id ? 'Starting…' : `Renew ${service.name} (${latestRenewable.reference})`}
                            </button>
                          )}

                          {canStart && (
                            <button
                              type="button"
                              className={latestRenewable ? 'btn-outline btn-sm w-full' : 'btn-primary btn-sm w-full'}
                              disabled={busy !== null}
                              onClick={() => start(service)}
                            >
                              {busy === service.code ? 'Starting…' : latestRenewable ? `Start a new ${service.name} application` : `Start ${service.name} application`}
                            </button>
                          )}

                          {blockedByCitizenship && <p className="text-xs text-muted">As a citizen of the Kingdom you do not need visas, work permits or residency.</p>}
                          {alreadyCitizen && <p className="text-xs text-muted">You are already a citizen of the Kingdom of Eelam.</p>}
                          {blockedByResidency && !openApp && (
                            <p className="text-xs text-muted">You already hold Permanent Residency. Use “Renew” on your approved application to request a review.</p>
                          )}
                          {blockedByActiveVisa && !openApp && !latestRenewable && (
                            <p className="text-xs text-muted">You already hold an active {service.name}.</p>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}

          {applications.length > 0 && (
            <section className="card">
              <div className="card-header">
                <h2 className="card-title">My applications</h2>
                <Link to="/dashboard" className="btn-ghost btn-sm">Open dashboard</Link>
              </div>
              <ul className="divide-y divide-line">
                {applications.map((app) => (
                  <li key={app.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                        {app.service_name} <span className="font-mono text-xs font-normal text-muted">{app.reference}</span> <StatusBadge status={app.status} />
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Link to={`/applications/${app.id}`} className="btn-outline btn-sm">
                        {app.status === 'draft' || app.status === 'additional_info_required' ? 'Continue' : 'View'}
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
