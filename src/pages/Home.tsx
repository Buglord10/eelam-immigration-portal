import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useLocation } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { PublicConfig, ServiceDef } from '../lib/types';
import { Flag, Spinner, StatusBadge } from '../components/ui';

const FAQS: { q: string; a: ReactNode }[] = [
  {
    q: 'How do I apply for citizenship, a visa or residency?',
    a: 'Sign in with Discord, confirm your Minecraft username, then choose "Apply for a service" in your dashboard. Pick a service, answer the questions at your own pace, save a draft if you need to, and submit when you are ready.',
  },
  {
    q: 'How long does it take to process an application?',
    a: 'Every application is reviewed by an immigration officer. You will get a notification on this website and a Discord direct message when your application is submitted, when an officer needs more information, and when a decision is made. You can follow each step in your dashboard.',
  },
  {
    q: 'What is the difference between citizenship and permanent residency?',
    a: 'Citizenship is permanent. A citizen receives the "Eelamese Citizen" Discord role and a Certificate of Citizenship, and can no longer be affected by visa expiry. Permanent residents may live in the Kingdom without a temporary visa, receive the "Permanent Resident" Discord role and a Certificate of Permanent Residency, and their residency is reviewed at the interval set by the Authority. Permanent residency is also the normal path to Standard Citizenship.',
  },
  {
    q: 'Do I need a visa to visit the Kingdom?',
    a: 'Visitors, business travellers, diplomats and workers need a valid visa or work permit. Choose the visa that matches your purpose, wait for approval, and download your official document from your dashboard.',
  },
  {
    q: 'How do I renew my visa or my permanent residency?',
    a: 'Open your dashboard and press "Renew" on an approved application. This creates a new application linked to the old one. When the renewal is approved, the new visa or residency record becomes active and the old record is kept as history.',
  },
  {
    q: 'What happens when my visa expires?',
    a: 'The Authority sends reminders before the expiry date. On the expiry date the visa record is marked Expired, the temporary Discord role is removed and you are notified. Your citizenship is never affected by a visa expiry. You can apply for a new visa or a renewal from your dashboard.',
  },
  {
    q: 'An officer asked me for more information. What should I do?',
    a: 'Your application status changes to "Additional Information Required" and the officer\'s question appears in the application. Add the missing details or files and submit the application again.',
  },
  {
    q: 'How can I check that an official document is genuine?',
    a: 'Every official document has a document number, a QR code and a verification link. Scan the QR code or open the "Verify a document" page. The verification page confirms the document type, number and current status without showing private applicant information.',
  },
  {
    q: 'Can I hold more than one visa at the same time?',
    a: 'No. When a new visa or work permit is approved, older temporary visas are replaced. Citizenship and permanent residency take priority: a citizen or permanent resident does not hold a temporary visa role.',
  },
  {
    q: 'What is the difference between the permission levels in the officer area?',
    a: 'Applicants (level 1) see only their own applications. Immigration Officers (level 2) review and decide standard applications. Senior Immigration Officers (level 3) manage officers and decide sensitive applications. The King / Super Administrator (level 4) has full control, including settings and role mappings.',
  },
];

function CategoryIcon({ category }: { category: string }) {
  const common = 'h-6 w-6';
  if (category === 'citizenship') {
    return (
      <svg viewBox="0 0 24 24" className={common} fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <path d="M3 18h18M5 18V9l4 3 3-6 3 6 4-3v9" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="12" cy="18" r="0.6" fill="currentColor" />
      </svg>
    );
  }
  if (category === 'visa') {
    return (
      <svg viewBox="0 0 24 24" className={common} fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <rect x="4" y="3" width="16" height="18" rx="2" />
        <path d="M8 8h8M8 12h5" strokeLinecap="round" />
        <circle cx="15.5" cy="15.5" r="2" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={common} fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <path d="M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SectionHeading({ kicker, title, children, tone = 'green' }: { id?: string; kicker: string; title: string; children?: ReactNode; tone?: 'green' | 'burgundy' }) {
  return (
    <div className="mb-8 max-w-3xl">
      <p className={`kicker ${tone === 'green' ? 'text-royal-green' : 'text-royal-burgundy'}`}>{kicker}</p>
      <h2 className="mt-2 font-display text-3xl font-bold text-royal-burgundy sm:text-4xl">{title}</h2>
      {children && <div className="mt-3 text-base leading-relaxed text-ink/75">{children}</div>}
    </div>
  );
}

function validityLabel(service: ServiceDef): string {
  if (service.category === 'citizenship') return 'Permanent';
  if (service.category === 'residency') return service.review_period_months ? `Reviewed every ${service.review_period_months} months` : 'Permanent';
  return service.validity_days ? `${service.validity_days} days` : 'Set by officer';
}

function ServiceCard({ service, applyLink, tone }: { service: ServiceDef; applyLink: string; tone: 'green' | 'burgundy' }) {
  const accentText = tone === 'green' ? 'text-royal-green' : 'text-royal-burgundy';
  const iconBg = tone === 'green' ? 'bg-royal-green-tint text-royal-green' : 'bg-royal-burgundy-tint text-royal-burgundy';
  return (
    <article className="card flex h-full flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${iconBg}`}>
            <CategoryIcon category={service.category} />
          </span>
          <h3 className={`font-display text-lg leading-tight font-bold ${accentText}`}>{service.name}</h3>
        </div>
      </div>
      <p className="mt-3 flex-1 text-sm leading-relaxed text-ink/75">{service.summary}</p>
      {service.eligibility.length > 0 && (
        <ul className="mt-4 space-y-1.5 text-sm text-ink/80">
          {service.eligibility.slice(0, 3).map((item) => (
            <li key={item} className="flex gap-2">
              <svg viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 shrink-0 text-royal-green" fill="currentColor" aria-hidden="true">
                <path d="M10 1.7a8.3 8.3 0 100 16.6 8.3 8.3 0 000-16.6zm3.9 6.2l-4.6 5.3a.8.8 0 01-1.2 0L6 10.9a.8.8 0 111.2-1l.9 1 4-4.6a.8.8 0 011.2 1z" />
              </svg>
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4 text-xs">
        <span className="badge border border-royal-gold/60 bg-royal-gold-tint text-ink/85">{validityLabel(service)}</span>
        {service.renewal_allowed && <span className="badge border border-line bg-parchment text-ink/70">Renewable</span>}
      </div>
      <Link to={applyLink} className="btn-primary btn-sm mt-4 self-start">
        Apply for {service.name}
      </Link>
    </article>
  );
}

function StatusLegend() {
  const statuses = ['draft', 'submitted', 'under_review', 'additional_info_required', 'approved', 'rejected', 'expired', 'withdrawn'];
  const explanation: Record<string, string> = {
    draft: 'Saved but not sent to the Authority yet. Only you can see it.',
    submitted: 'Sent to the Authority and waiting for an officer to start the review.',
    under_review: 'An officer is reviewing your answers and documents.',
    additional_info_required: 'The officer needs more details. Add them and submit again.',
    approved: 'Your application was approved. Your document is in your dashboard.',
    rejected: 'The application was refused. The reason is shown in your dashboard.',
    expired: 'A visa or permit reached its expiry date. It no longer gives any right to stay.',
    withdrawn: 'You cancelled the application before a decision was made.',
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {statuses.map((status) => (
        <div key={status} className="flex items-start gap-3 rounded-lg border border-line bg-white p-3.5">
          <StatusBadge status={status} />
          <p className="text-sm leading-snug text-ink/75">{explanation[status]}</p>
        </div>
      ))}
    </div>
  );
}

export default function Home() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { me } = useAuth();
  const location = useLocation();
  const applyLink = me?.authenticated ? '/apply' : '/login';

  useEffect(() => {
    api<PublicConfig>('/api/public/config')
      .then(setConfig)
      .catch(() => setError('The service catalogue could not be loaded. Please refresh the page.'));
  }, []);

  useEffect(() => {
    if (!location.hash) return;
    const id = location.hash.slice(1);
    const timer = window.setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [location.hash, config]);

  const services = config?.services ?? [];
  const citizenship = services.filter((s) => s.category === 'citizenship');
  const visas = services.filter((s) => s.category === 'visa');
  const residency = services.filter((s) => s.category === 'residency').sort((a, b) => a.order - b.order);
  const residencyService = residency[0];
  const reminderDays = config?.reminders.days ?? [7, 2];
  const reminderText = [...reminderDays].sort((a, b) => b - a).join(' and ');

  return (
    <div>
      {/* ------------------------------------------------------------------ Hero */}
      <section className="hero-pattern relative overflow-hidden text-ivory">
        <div className="pointer-events-none absolute -right-24 -bottom-24 hidden h-[420px] opacity-[0.07] lg:block" aria-hidden="true">
          <Flag className="h-full w-auto" alt="" />
        </div>
        <div className="container-page relative grid items-center gap-10 py-14 lg:grid-cols-[1.15fr_0.85fr] lg:py-20">
          <div>
            <p className="kicker flex items-center gap-2 text-royal-gold">
              <span className="inline-block h-[2px] w-8 bg-royal-gold" />
              Official portal of the Kingdom of Eelam
            </p>
            <h1 className="mt-3 font-display text-4xl leading-[1.08] font-bold text-white sm:text-5xl lg:text-[3.4rem]">
              Immigration and Citizenship Authority
              <span className="mt-2 block text-royal-gold">Kingdom of Eelam</span>
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-ivory/85 sm:text-lg">
              The Authority welcomes new visitors and settlers, and grants citizenship, visas, work permits and permanent residency under the laws of the Kingdom. Apply online, follow every step in your dashboard, and receive official documents that can be verified by anyone.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link to={applyLink} className="btn-gold px-6 py-3 text-base">
                Apply Now
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                  <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Link>
              {!me?.authenticated && (
                <Link to="/login" className="btn border border-white/40 bg-white/10 px-5 py-3 text-base text-white hover:bg-white/20">
                  Login with Discord
                </Link>
              )}
              <Link to="/immigration#services" className="btn px-5 py-3 text-base text-ivory/90 hover:bg-white/10">
                Explore services
              </Link>
            </div>
            <dl className="mt-9 grid max-w-2xl gap-4 sm:grid-cols-3">
              {[
                ['9 services', 'Citizenship, visas and residency'],
                ['Every decision recorded', 'In the National Immigration Register'],
                ['Documents verified', 'QR code on every official document'],
              ].map(([title, text]) => (
                <div key={title} className="border-l-2 border-royal-gold/70 pl-3">
                  <dt className="font-display text-base font-bold text-white">{title}</dt>
                  <dd className="mt-0.5 text-xs leading-snug text-ivory/70">{text}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="relative">
            <div className="rounded-2xl bg-white/10 p-5 ring-1 ring-royal-gold/50 backdrop-blur-sm sm:p-7">
              <div className="flex justify-center rounded-xl bg-white p-5 shadow-2xl sm:p-7">
                <Flag className="h-40 w-auto sm:h-52" />
              </div>
              <p className="mt-4 text-center text-[11px] font-bold tracking-[0.22em] text-royal-gold uppercase">Official flag of the Kingdom of Eelam</p>
              <p className="mt-1 text-center text-xs text-ivory/70">Golden lion on a burgundy field · Green · Gold · Burgundy · Orange</p>
            </div>
          </div>
        </div>
        <div className="gold-rule" />
      </section>

      {/* ------------------------------------------------------------------ About */}
      <section className="container-page py-14">
        <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <SectionHeading kicker="About the Authority" title="A sovereign service for the people of the Kingdom">
              The Immigration and Citizenship Authority decides who may visit, work, live and belong in the Kingdom of Eelam. Officers appointed by the Crown review every application. The King / Super Administrator sets the rules and the Discord role mappings, and every decision is written to the immigration register and the audit log.
            </SectionHeading>
            <div className="grid gap-4 sm:grid-cols-3">
              {[
                ['Dignity', 'Every applicant is treated fairly and with respect.'],
                ['Clarity', 'Rules, requirements and statuses are published openly.'],
                ['Integrity', 'Decisions, documents and roles are recorded and auditable.'],
              ].map(([title, text]) => (
                <div key={title} className="rounded-xl border border-line bg-white p-4">
                  <div className="mb-2 h-1 w-8 rounded-full bg-royal-gold" />
                  <p className="font-display font-bold text-royal-green">{title}</p>
                  <p className="mt-1 text-sm text-ink/70">{text}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="card overflow-hidden">
            <div className="bg-royal-burgundy px-5 py-4">
              <p className="kicker text-royal-gold">How it works</p>
              <p className="font-display text-xl font-bold text-white">Four steps from arrival to approval</p>
            </div>
            <ol className="divide-y divide-line">
              {[
                ['01', 'Sign in with Discord', 'Your Discord account is your secure identity. Link your Minecraft username once.'],
                ['02', 'Choose a service and apply', 'Answer the configured questions and upload supporting files. Save a draft at any time.'],
                ['03', 'Officer review', 'An officer studies your application. They may ask for more information.'],
                ['04', 'Decision and documents', 'Approved? Download your official document and receive your Discord role.'],
              ].map(([num, title, text]) => (
                <li key={num} className="flex gap-4 px-5 py-4">
                  <span className="font-display text-lg font-bold text-royal-green">{num}</span>
                  <div>
                    <p className="font-semibold text-ink">{title}</p>
                    <p className="mt-0.5 text-sm text-ink/70">{text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------------ Services */}
      <section id="services" className="scroll-mt-28 bg-parchment/60 py-14">
        <div className="container-page">
          <SectionHeading kicker="Services" title="What would you like to apply for?">
            Every service below has its own questions, requirements, validity rules and renewal policy. The Authority publishes them here directly from the official configuration.
          </SectionHeading>
          {error && <div className="mb-6 rounded-lg border border-royal-burgundy/30 bg-royal-burgundy-tint px-4 py-3 text-sm text-royal-burgundy">{error}</div>}
          {!config && !error && <Spinner label="Loading the service catalogue…" />}
          {config && (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {services.map((service) => (
                <ServiceCard key={service.code} service={service} applyLink={applyLink} tone={service.category === 'citizenship' ? 'burgundy' : 'green'} />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ------------------------------------------------------------------ Citizenship */}
      <section id="citizenship" className="container-page scroll-mt-28 py-14">
        <SectionHeading kicker="Citizenship" title="Belonging to the Kingdom of Eelam">
          Citizenship is permanent. It gives you the rights of a citizen under the Constitution and the "Eelamese Citizen" Discord role. Citizenship is never removed when a visa or permit expires. Choose the route that matches your history with the Kingdom; the Authority decides each application on its own facts.
        </SectionHeading>
        {!config && !error && <Spinner />}
        <div className="grid gap-5 lg:grid-cols-2">
          {(citizenship.length ? citizenship : []).map((service) => (
            <article key={service.code} className="card overflow-hidden">
              <div className="h-1 bg-royal-burgundy" />
              <div className="p-5 sm:p-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="kicker text-royal-burgundy">Citizenship route</p>
                    <h3 className="mt-1 font-display text-xl font-bold text-royal-burgundy">{service.name}</h3>
                  </div>
                  <span className="badge shrink-0 border border-royal-gold/60 bg-royal-gold-tint text-ink/85">Permanent</span>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-ink/75">{service.description}</p>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div>
                    <p className="text-xs font-bold tracking-wider text-royal-green uppercase">Eligibility</p>
                    <ul className="mt-2 space-y-1.5 text-sm text-ink/80">
                      {service.eligibility.map((item) => (
                        <li key={item} className="flex gap-2">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-royal-green" aria-hidden="true" />
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="text-xs font-bold tracking-wider text-royal-burgundy uppercase">Conditions</p>
                    <ul className="mt-2 space-y-1.5 text-sm text-ink/80">
                      {service.conditions.map((item) => (
                        <li key={item} className="flex gap-2">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-royal-gold" aria-hidden="true" />
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-line pt-4">
                  <Link to={applyLink} className="btn-burgundy btn-sm">
                    Apply for {service.name}
                  </Link>
                  <span className="text-xs text-muted">
                    {service.min_reviewer_level && service.min_reviewer_level >= 3 ? 'Decided by a Senior Immigration Officer or the King' : 'Reviewed by an immigration officer'}
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------------------ Visas */}
      <section id="visas" className="scroll-mt-28 bg-royal-green-tint/60 py-14">
        <div className="container-page">
          <SectionHeading kicker="Visas and Work Permits" title="Visiting, trading, diplomacy and work">
            A visa gives you permission to stay in the Kingdom for a set time and a matching Discord role. Reminders are sent {reminderText} before a visa expires. When a visa expires, the temporary role is removed and the record is marked Expired. You can renew an approved visa at any time.
          </SectionHeading>
          {!config && !error && <Spinner />}
          <div className="grid gap-5 md:grid-cols-2">
            {visas.map((service) => (
              <article key={service.code} className="card flex flex-col overflow-hidden">
                <div className="flex items-center gap-3 border-b border-line bg-white px-5 py-4">
                  <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-royal-green-tint text-royal-green">
                    <CategoryIcon category="visa" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="font-display text-lg leading-tight font-bold text-royal-green">{service.name}</h3>
                    <p className="truncate text-xs text-muted">{service.summary}</p>
                  </div>
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <p className="text-sm leading-relaxed text-ink/75">{service.description}</p>
                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <div className="rounded-lg border border-line bg-parchment/50 px-3 py-2">
                      <p className="text-[10px] font-bold tracking-wider text-muted uppercase">Standard validity</p>
                      <p className="font-display text-lg font-bold text-royal-burgundy">{service.validity_days ?? '—'} days</p>
                    </div>
                    <div className="rounded-lg border border-line bg-parchment/50 px-3 py-2">
                      <p className="text-[10px] font-bold tracking-wider text-muted uppercase">Renewal</p>
                      <p className="font-display text-lg font-bold text-royal-burgundy">
                        {service.renewal_allowed ? `${service.renewal_validity_days ?? service.validity_days ?? '—'} days` : 'Not available'}
                      </p>
                    </div>
                  </div>
                  <div className="mt-4">
                    <p className="text-xs font-bold tracking-wider text-royal-green uppercase">Conditions of use</p>
                    <ul className="mt-2 space-y-1.5 text-sm text-ink/80">
                      {service.conditions.map((item) => (
                        <li key={item} className="flex gap-2">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-royal-gold" aria-hidden="true" />
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="mt-5 flex items-center justify-between gap-3 border-t border-line pt-4">
                    <Link to={applyLink} className="btn-primary btn-sm">
                      Apply for {service.name}
                    </Link>
                    <span className="text-xs text-muted">
                      {service.min_reviewer_level && service.min_reviewer_level >= 3 ? 'Senior officer decision' : 'Officer decision'}
                    </span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------------ Residency */}
      <section id="residency" className="container-page scroll-mt-28 py-14">
        <div className="grid gap-8 lg:grid-cols-[1.05fr_0.95fr]">
          <div>
            <SectionHeading kicker="Permanent Residency" title="Make the Kingdom your home">
              {residencyService?.description ?? 'Permanent Residency allows you to live in the Kingdom without a temporary visa. It is the normal path to Standard Citizenship.'}
            </SectionHeading>
            <div className="card p-5 sm:p-6">
              <p className="text-xs font-bold tracking-wider text-royal-green uppercase">Eligibility requirements</p>
              <ul className="mt-3 space-y-2 text-sm text-ink/80">
                {(residencyService?.eligibility ?? []).map((item) => (
                  <li key={item} className="flex gap-2.5">
                    <svg viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 shrink-0 text-royal-green" fill="currentColor" aria-hidden="true">
                      <path d="M10 1.7a8.3 8.3 0 100 16.6 8.3 8.3 0 000-16.6zm3.9 6.2l-4.6 5.3a.8.8 0 01-1.2 0L6 10.9a.8.8 0 111.2-1l.9 1 4-4.6a.8.8 0 011.2 1z" />
                    </svg>
                    {item}
                  </li>
                ))}
              </ul>
              <p className="mt-5 text-xs font-bold tracking-wider text-royal-burgundy uppercase">Conditions</p>
              <ul className="mt-2 space-y-1.5 text-sm text-ink/80">
                {(residencyService?.conditions ?? []).map((item) => (
                  <li key={item} className="flex gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-royal-gold" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
              <Link to={applyLink} className="btn-primary mt-6">
                Apply for Permanent Residency
              </Link>
            </div>
          </div>
          <div className="space-y-4">
            <div className="card border-t-4 border-t-royal-green p-5">
              <p className="kicker text-royal-green">Permanent Resident</p>
              <h3 className="mt-1 font-display text-xl font-bold text-royal-burgundy">Residency in the Kingdom</h3>
              <ul className="mt-3 space-y-2 text-sm text-ink/80">
                <li>Live in the Kingdom without a temporary visa.</li>
                <li>Receive the "Permanent Resident" Discord role and a Certificate of Permanent Residency.</li>
                <li>Residency is reviewed at the interval set by the Authority. You will be reminded before your review is due.</li>
                <li>Apply for Standard Citizenship when you meet the route requirements.</li>
              </ul>
            </div>
            <div className="card border-t-4 border-t-royal-burgundy p-5">
              <p className="kicker text-royal-burgundy">Citizen</p>
              <h3 className="mt-1 font-display text-xl font-bold text-royal-burgundy">Citizenship of the Kingdom</h3>
              <ul className="mt-3 space-y-2 text-sm text-ink/80">
                <li>Citizenship is permanent and is never removed when a visa expires.</li>
                <li>Receive the "Eelamese Citizen" Discord role and a Certificate of Citizenship.</li>
                <li>Permanent residents and citizens are different statuses in the national register and in Discord.</li>
                <li>Citizens do not need visas or work permits in the Kingdom.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------------ Information */}
      <section id="information" className="scroll-mt-28 bg-parchment/60 py-14">
        <div className="container-page">
          <SectionHeading kicker="Immigration Information" title="Rules, requirements and what to expect">
            Everything you need to know before you apply. These rules apply to every service, in addition to the requirements shown for each service.
          </SectionHeading>
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="card p-5 sm:p-6">
              <h3 className="font-display text-xl font-bold text-royal-burgundy">Requirements for every application</h3>
              <ul className="mt-4 space-y-2.5 text-sm text-ink/80">
                {[
                  'A Discord account that is a member of the official Kingdom of Eelam server.',
                  'A Minecraft username linked to your account during onboarding (3-16 letters, numbers or underscores).',
                  'Complete and truthful answers to every required question.',
                  'Supporting files (optional): PDF, PNG, JPEG or WebP, up to 5 MB each. Files are stored privately and only you and officers can open them.',
                  'Only one open application per service at a time. Withdraw an open application to start another.',
                ].map((item) => (
                  <li key={item} className="flex gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-royal-green" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <div className="card p-5 sm:p-6">
              <h3 className="font-display text-xl font-bold text-royal-burgundy">Immigration rules</h3>
              <ul className="mt-4 space-y-2.5 text-sm text-ink/80">
                {[
                  'You must hold a valid visa or work permit while you stay in the Kingdom, unless you are a Permanent Resident or a Citizen.',
                  'A new approved visa replaces any older temporary visa. Only one temporary visa is active at a time.',
                  'When Permanent Residency or Citizenship is granted, temporary visas are closed.',
                  'Visa expiry removes the temporary Discord role. Citizenship is never affected by a visa expiry.',
                  'The Authority may request more information before a decision. Applications stay open while information is missing.',
                  'False or misleading information can lead to rejection and may affect future applications.',
                  'Approval of a visa, permit or residency is decided by an authorised officer under the rules set by the King / Super Administrator.',
                ].map((item) => (
                  <li key={item} className="flex gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-royal-burgundy" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <h3 className="mt-10 mb-4 font-display text-2xl font-bold text-royal-burgundy">Application statuses</h3>
          <StatusLegend />

          <div className="mt-8 rounded-xl border border-royal-gold/60 bg-royal-gold-tint p-5 sm:p-6">
            <p className="kicker text-royal-gold-dark">After approval</p>
            <div className="mt-3 grid gap-4 md:grid-cols-3 text-sm text-ink/80">
              <div>
                <p className="font-semibold text-ink">Official document</p>
                <p className="mt-1">Your certificate, visa or permit appears in your dashboard. It carries the flag, your Minecraft username, a unique document number, a QR code and a public verification link.</p>
              </div>
              <div>
                <p className="font-semibold text-ink">Discord role</p>
                <p className="mt-1">The Authority assigns the Discord role that matches your new status and removes roles that no longer apply. If Discord is unavailable, your approval stays valid and officers retry the sync.</p>
              </div>
              <div>
                <p className="font-semibold text-ink">Reminders</p>
                <p className="mt-1">The Authority sends notices {reminderText} before a visa expires, on the expiry date, and by Discord direct message when possible.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------------ FAQ */}
      <section id="faqs" className="container-page scroll-mt-28 py-14">
        <SectionHeading kicker="FAQs" title="Frequently asked questions">
          Short answers to the questions new players and residents ask most.
        </SectionHeading>
        <div className="grid gap-3 lg:grid-cols-2">
          {FAQS.map((item) => (
            <details key={item.q} className="card group p-0 open:shadow-md">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-semibold text-ink marker:hidden">
                <span>{item.q}</span>
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-royal-green-tint text-royal-green transition-transform group-open:rotate-45" aria-hidden="true">
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4">
                    <path d="M12 5v14M5 12h14" strokeLinecap="round" />
                  </svg>
                </span>
              </summary>
              <div className="border-t border-line px-5 py-4 text-sm leading-relaxed text-ink/80">{item.a}</div>
            </details>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------------------ Contact + CTA */}
      <section id="contact" className="scroll-mt-28 pb-4">
        <div className="container-page">
          <div className="hero-pattern overflow-hidden rounded-2xl text-ivory">
            <div className="grid gap-8 p-7 sm:p-10 lg:grid-cols-[1.1fr_0.9fr]">
              <div>
                <p className="kicker text-royal-gold">Contact the Authority</p>
                <h2 className="mt-2 font-display text-3xl font-bold text-white">Questions before you apply?</h2>
                <p className="mt-3 max-w-xl text-sm leading-relaxed text-ivory/80">
                  The Immigration Office answers questions about services, documents and decisions. For questions about a specific application, open the application in your dashboard and reply there, or send a message to the reviewing officer.
                </p>
                <div className="mt-6 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg bg-white/10 p-4 ring-1 ring-white/15">
                    <p className="text-[10px] font-bold tracking-widest text-royal-gold uppercase">Email</p>
                    <a href="mailto:immigration@kingdom-of-eelam.example" className="mt-1 block text-sm font-semibold break-all text-white underline decoration-royal-gold/60 underline-offset-4">
                      immigration@kingdom-of-eelam.example
                    </a>
                  </div>
                  <div className="rounded-lg bg-white/10 p-4 ring-1 ring-white/15">
                    <p className="text-[10px] font-bold tracking-widest text-royal-gold uppercase">Discord</p>
                    <p className="mt-1 text-sm font-semibold text-white">Official Kingdom of Eelam server</p>
                    <p className="text-xs text-ivory/70">Open a ticket in the immigration channel</p>
                  </div>
                </div>
              </div>
              <div className="flex flex-col justify-center rounded-xl bg-white/10 p-6 ring-1 ring-royal-gold/40">
                <div className="mb-4 flex justify-center rounded-lg bg-white p-4">
                  <Flag className="h-24 w-auto" />
                </div>
                <p className="text-center font-display text-xl font-bold text-white">Ready to begin?</p>
                <p className="mt-1 text-center text-sm text-ivory/75">Sign in with Discord, link your Minecraft username and apply online in minutes.</p>
                <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
                  <Link to={applyLink} className="btn-gold justify-center">
                    Apply Now
                  </Link>
                  {me?.authenticated ? (
                    <Link to="/dashboard" className="btn justify-center border border-white/40 bg-white/10 text-white hover:bg-white/20">
                      Open my dashboard
                    </Link>
                  ) : (
                    <Link to="/login" className="btn justify-center border border-white/40 bg-white/10 text-white hover:bg-white/20">
                      Login with Discord
                    </Link>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

// Unused import guard for helpers that may be added later.
