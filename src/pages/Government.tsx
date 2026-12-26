import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { CATEGORY_LABELS } from '../lib/format';
import { usePublicContent } from '../lib/usePublicContent';
import type { PublicConfig } from '../lib/types';

export default function Government() {
  const { content, error } = usePublicContent();
  const [config, setConfig] = useState<PublicConfig | null>(null);

  useEffect(() => {
    api<PublicConfig>('/api/public/config').then(setConfig).catch(() => undefined);
  }, []);

  return (
    <div className="container-page py-10">
      <PageHeader
        kicker="Government"
        title="Ministries and departments"
        description="The Government of the Kingdom of Eelam serves the people through ministries, departments and public offices. Each body below publishes its services and contact details here."
      />

      {error && (
        <div role="alert" className="rounded-lg border border-royal-burgundy/30 bg-royal-burgundy-tint px-4 py-3 text-sm text-royal-burgundy">
          The list of departments could not be loaded. Please refresh the page.
        </div>
      )}
      {!content && !error && <Spinner label="Loading departments…" />}

      {content && (
        <div className="space-y-10">
          <section className="hero-pattern overflow-hidden rounded-2xl p-7 text-ivory sm:p-9">
            <p className="kicker text-royal-gold">How the Government works</p>
            <h2 className="mt-2 font-display text-2xl font-bold text-white sm:text-3xl">One portal, many public bodies</h2>
            <div className="mt-4 grid gap-4 text-sm leading-relaxed text-ivory/80 md:grid-cols-3">
              <p>
                <span className="font-semibold text-royal-gold">The Crown</span> appoints the ministers and the heads of departments. The King / Super Administrator sets the rules of the portal and the permission levels of officers.
              </p>
              <p>
                <span className="font-semibold text-royal-gold">Ministries and departments</span> decide applications for their own services. Every decision is recorded and can be checked by the applicant.
              </p>
              <p>
                <span className="font-semibold text-royal-gold">Public offices</span> help residents in person. Find their addresses and opening hours on the{' '}
                <Link to="/contact" className="font-semibold text-white underline decoration-royal-gold/60 underline-offset-4">
                  contact page
                </Link>
                .
              </p>
            </div>
          </section>

          <section className="grid gap-5 lg:grid-cols-2">
            {content.departments.map((dept) => {
              const deptServices = (config?.services ?? []).filter((s) => dept.categories.includes(s.category));
              return (
                <article key={dept.slug} id={dept.slug} className="card flex h-full flex-col p-6">
                  <p className="kicker text-royal-green">Ministry / Department</p>
                  <h2 className="mt-1 font-display text-2xl leading-tight font-bold text-royal-burgundy">{dept.name}</h2>
                  <p className="mt-1 text-xs font-semibold text-muted">Led by the {dept.lead}</p>
                  <p className="mt-3 text-sm leading-relaxed text-ink/75">{dept.description}</p>

                  <div className="mt-4">
                    <p className="text-[11px] font-bold tracking-wider text-royal-green uppercase">Responsibilities</p>
                    <ul className="mt-1.5 flex flex-wrap gap-1.5">
                      {dept.responsibilities.map((item) => (
                        <li key={item} className="rounded-full border border-line bg-parchment px-2.5 py-1 text-xs text-ink/75">
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {deptServices.length > 0 && (
                    <div className="mt-4">
                      <p className="text-[11px] font-bold tracking-wider text-royal-green uppercase">Online services</p>
                      <ul className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                        {deptServices.map((service) => (
                          <li key={service.code}>
                            <Link to={`/services?category=${service.category}&q=${encodeURIComponent(service.name)}`} className="text-sm font-semibold text-royal-green hover:underline">
                              {service.name}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <dl className="mt-5 grid gap-2 border-t border-line pt-4 text-xs text-ink/75 sm:grid-cols-2">
                    <div>
                      <dt className="font-bold tracking-wider text-muted uppercase">Address</dt>
                      <dd className="mt-0.5">{dept.address}</dd>
                    </div>
                    <div>
                      <dt className="font-bold tracking-wider text-muted uppercase">Opening hours</dt>
                      <dd className="mt-0.5">{dept.hours}</dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="font-bold tracking-wider text-muted uppercase">Email</dt>
                      <dd className="mt-0.5">
                        <a href={`mailto:${dept.email}`} className="font-semibold break-all text-royal-green underline underline-offset-2">
                          {dept.email}
                        </a>
                      </dd>
                    </div>
                  </dl>

                  {deptServices.length > 0 && (
                    <div className="mt-5 flex flex-wrap gap-2">
                      <Link to={dept.categories.length === 1 ? `/services?category=${dept.categories[0]}` : '/services'} className="btn-primary btn-sm">
                        View {dept.categories.map((c) => CATEGORY_LABELS[c] ?? c).join(', ')} services
                      </Link>
                    </div>
                  )}
                </article>
              );
            })}
          </section>
        </div>
      )}
    </div>
  );
}
