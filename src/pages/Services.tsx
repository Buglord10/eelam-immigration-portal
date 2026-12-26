import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageHeader, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { CATEGORY_LABELS, CATEGORY_ORDER, serviceAuthority } from '../lib/format';
import type { PublicConfig, ServiceDef } from '../lib/types';

function validityText(service: ServiceDef): string {
  if (service.category === 'citizenship') return 'Permanent';
  if (service.category === 'residency') return service.review_period_months ? `Reviewed every ${service.review_period_months} months` : 'Permanent';
  if (service.category === 'visa') return service.validity_days ? `${service.validity_days} days` : 'Set by officer';
  return service.validity_days ? `Valid for ${service.validity_days} days` : 'Permanent';
}

export default function Services() {
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [error, setError] = useState(false);

  const q = params.get('q') ?? '';
  const category = params.get('category') ?? 'all';
  const applyBase = me?.authenticated ? '/apply' : '/login';

  useEffect(() => {
    api<PublicConfig>('/api/public/config')
      .then(setConfig)
      .catch(() => setError(true));
  }, []);

  const services = config?.services ?? [];

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return services.filter((s) => {
      if (category !== 'all' && s.category !== category) return false;
      if (!needle) return true;
      const text = [s.name, s.summary, s.description, serviceAuthority(s), CATEGORY_LABELS[s.category] ?? s.category].join(' ').toLowerCase();
      return needle.split(/\s+/).every((word) => text.includes(word));
    });
  }, [services, q, category]);

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const categories = ['all', ...CATEGORY_ORDER.filter((c) => services.some((s) => s.category === c))];

  return (
    <div className="container-page py-10">
      <PageHeader
        kicker="Public services"
        title="Find a Government service"
        description="Every online service of the Kingdom of Eelam in one list. Sign in once to apply. Each service is decided by the responsible ministry or department."
      />

      <div className="mb-6 flex flex-col gap-3 sm:flex-row">
        <label htmlFor="service-search" className="sr-only">
          Search services
        </label>
        <input
          id="service-search"
          className="input flex-1"
          placeholder="Search by service name, department or keyword"
          value={q}
          onChange={(e) => setParam('q', e.target.value)}
        />
      </div>

      <div className="mb-8 flex flex-wrap gap-2" role="group" aria-label="Filter by department">
        {categories.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setParam('category', c === 'all' ? '' : c)}
            className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors ${
              category === c
                ? 'border-royal-green bg-royal-green text-white'
                : 'border-line bg-white text-ink/75 hover:border-royal-green hover:text-royal-green'
            }`}
          >
            {c === 'all' ? 'All services' : CATEGORY_LABELS[c] ?? c}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-royal-burgundy/30 bg-royal-burgundy-tint px-4 py-3 text-sm text-royal-burgundy">
          The service catalogue could not be loaded. Please refresh the page.
        </div>
      )}
      {!config && !error && <Spinner label="Loading services…" />}

      {config && (
        <div className="space-y-9">
          {CATEGORY_ORDER.filter((c) => (category === 'all' || category === c) && filtered.some((s) => s.category === c)).map((c) => {
            const group = filtered.filter((s) => s.category === c);
            return (
              <section key={c}>
                <div className="mb-4 flex items-center gap-3">
                  <h2 className="font-display text-2xl font-bold text-royal-burgundy">{CATEGORY_LABELS[c] ?? c}</h2>
                  <span className="h-px flex-1 bg-line" />
                </div>
                <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                  {group.map((service) => (
                    <article key={service.code} className="card flex h-full flex-col p-5">
                      <p className="text-[11px] font-bold tracking-wider text-royal-green uppercase">{serviceAuthority(service)}</p>
                      <h3 className="mt-1 font-display text-lg leading-tight font-bold text-royal-burgundy">{service.name}</h3>
                      <p className="mt-2 flex-1 text-sm leading-relaxed text-ink/75">{service.summary}</p>
                      {service.eligibility.length > 0 && (
                        <ul className="mt-3 space-y-1 text-sm text-ink/75">
                          {service.eligibility.slice(0, 3).map((item) => (
                            <li key={item} className="flex gap-2">
                              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-royal-gold" aria-hidden="true" />
                              {item}
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4 text-xs">
                        <span className="badge border border-royal-gold/60 bg-royal-gold-tint text-ink/85">{validityText(service)}</span>
                        {service.renewal_allowed && <span className="badge border border-line bg-parchment text-ink/70">Renewable</span>}
                      </div>
                      <Link to={`${applyBase}?service=${encodeURIComponent(service.code)}`} className="btn-primary btn-sm mt-4 self-start">
                        Apply for {service.name}
                      </Link>
                    </article>
                  ))}
                </div>
              </section>
            );
          })}

          {filtered.length === 0 && (
            <div className="rounded-xl border border-dashed border-line bg-white px-5 py-12 text-center">
              <p className="font-display text-lg font-bold text-royal-burgundy">No service matches your search</p>
              <p className="mt-1 text-sm text-muted">Try a different word, or choose “All services”.</p>
              <button
                type="button"
                className="btn-outline btn-sm mt-4"
                onClick={() => {
                  setParams(new URLSearchParams(), { replace: true });
                }}
              >
                Clear search
              </button>
            </div>
          )}

          <div className="rounded-xl border border-royal-gold/60 bg-royal-gold-tint p-5 text-sm text-ink/80">
            <p className="font-semibold text-ink">Immigration services</p>
            <p className="mt-1">
              Citizenship, visas, work permits and permanent residency have their own information pages.{' '}
              <Link to="/immigration" className="font-semibold text-royal-green underline underline-offset-2">
                Open the Immigration and Citizenship Authority page
              </Link>
              .
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
