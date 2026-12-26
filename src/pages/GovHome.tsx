import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Flag, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { serviceAuthority } from '../lib/format';
import { usePublicContent } from '../lib/usePublicContent';
import type { PublicConfig, ServiceDef } from '../lib/types';

const FEATURED = [
  'civil_birth_certificate',
  'transport_driving_licence',
  'business_registration',
  'health_card',
  'visa_visitor',
  'citizenship_standard',
];

export default function GovHome() {
  const { me } = useAuth();
  const navigate = useNavigate();
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [query, setQuery] = useState('');
  const { content } = usePublicContent();
  const applyLink = me?.authenticated ? '/apply' : '/login';

  useEffect(() => {
    api<PublicConfig>('/api/public/config').then(setConfig).catch(() => undefined);
  }, []);

  const services = config?.services ?? [];
  const featured = FEATURED.map((code) => services.find((s) => s.code === code)).filter((s): s is ServiceDef => Boolean(s));
  const news = content?.news.slice(0, 3) ?? [];
  const departments = content?.departments ?? [];

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const q = query.trim();
    navigate(q ? `/services?q=${encodeURIComponent(q)}` : '/services');
  };

  return (
    <div>
      {/* Hero */}
      <section className="hero-pattern relative overflow-hidden text-ivory">
        <div className="container-page grid items-center gap-10 py-14 lg:grid-cols-[1.15fr_0.85fr] lg:py-20">
          <div>
            <p className="kicker flex items-center gap-2 text-royal-gold">
              <span className="inline-block h-[2px] w-8 bg-royal-gold" />
              Official portal of the Government of the Kingdom of Eelam
            </p>
            <h1 className="mt-3 font-display text-4xl leading-[1.08] font-bold text-white sm:text-5xl lg:text-[3.3rem]">
              Every public service,
              <span className="mt-2 block text-royal-gold">one Government portal</span>
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-ivory/85 sm:text-lg">
              Apply for certificates, licences, registrations, visas and more. Sign in once and use the same account for every ministry and department in the Kingdom of Eelam.
            </p>

            <form onSubmit={onSubmit} className="mt-7 flex max-w-xl flex-col gap-2 sm:flex-row" role="search">
              <label htmlFor="home-search" className="sr-only">
                Search public services
              </label>
              <input
                id="home-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="input flex-1 border-white/30 bg-white/95 text-ink placeholder:text-muted"
                placeholder="Search services, for example: birth certificate, licence, visa"
              />
              <button type="submit" className="btn-gold justify-center px-6 py-3">
                Find a service
              </button>
            </form>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Link to={applyLink} className="btn px-5 py-3 text-base text-ivory/90 hover:bg-white/10">
                Apply online
              </Link>
              <Link to="/government" className="btn px-5 py-3 text-base text-ivory/90 hover:bg-white/10">
                Ministries and departments
              </Link>
            </div>
          </div>
          <div className="relative">
            <div className="rounded-2xl bg-white/10 p-5 ring-1 ring-royal-gold/50 backdrop-blur-sm sm:p-7">
              <div className="flex justify-center rounded-xl bg-white p-5 shadow-2xl sm:p-7">
                <Flag className="h-40 w-auto sm:h-52" />
              </div>
              <p className="mt-4 text-center text-[11px] font-bold tracking-[0.22em] text-royal-gold uppercase">Official flag of the Kingdom of Eelam</p>
              <p className="mt-1 text-center text-xs text-ivory/70">Official website · Government of the Kingdom of Eelam</p>
            </div>
          </div>
        </div>
        <div className="gold-rule" />
      </section>

      {/* Popular services */}
      <section className="container-page py-14">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="kicker text-royal-green">Public services</p>
            <h2 className="mt-2 font-display text-3xl font-bold text-royal-burgundy sm:text-4xl">Popular services</h2>
          </div>
          <Link to="/services" className="btn-outline btn-sm">
            See all services
          </Link>
        </div>
        {!config ? (
          <Spinner label="Loading services…" />
        ) : (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {featured.map((service) => (
              <article key={service.code} className="card flex h-full flex-col p-5">
                <p className="text-[11px] font-bold tracking-wider text-royal-green uppercase">{serviceAuthority(service)}</p>
                <h3 className="mt-1 font-display text-lg leading-tight font-bold text-royal-burgundy">{service.name}</h3>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-ink/75">{service.summary}</p>
                <Link to={applyLink} className="btn-primary btn-sm mt-4 self-start">
                  Apply online
                </Link>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* One account */}
      <section className="bg-royal-green-tint/60 py-14">
        <div className="container-page grid gap-8 lg:grid-cols-[0.9fr_1.1fr]">
          <div>
            <p className="kicker text-royal-green">One account</p>
            <h2 className="mt-2 font-display text-3xl font-bold text-royal-burgundy sm:text-4xl">One account for every public service</h2>
            <p className="mt-3 text-base leading-relaxed text-ink/75">
              Every ministry and department uses the same secure account. You do not need to register again for each office. Your applications, messages and official documents stay together in your dashboard.
            </p>
            <Link to={applyLink} className="btn-primary mt-5">
              {me?.authenticated ? 'Open the service catalogue' : 'Sign in to apply'}
            </Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              ['Apply online', 'Answer the questions for the service at your own pace. Save a draft and finish later.'],
              ['Follow every step', 'See the status of each application and get a message when an officer needs more information or makes a decision.'],
              ['Get official documents', 'Approved services produce an official document with a QR code. Anyone can check it on the verification page.'],
            ].map(([title, text]) => (
              <div key={title} className="rounded-xl border border-line bg-white p-4">
                <div className="mb-2 h-1 w-8 rounded-full bg-royal-gold" />
                <p className="font-display font-bold text-royal-green">{title}</p>
                <p className="mt-1 text-sm text-ink/70">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Departments */}
      <section className="container-page py-14">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="kicker text-royal-green">Government</p>
            <h2 className="mt-2 font-display text-3xl font-bold text-royal-burgundy sm:text-4xl">Ministries and departments</h2>
          </div>
          <Link to="/government" className="btn-outline btn-sm">
            About the Government
          </Link>
        </div>
        {!content ? (
          <Spinner label="Loading departments…" />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {departments.map((dept) => (
              <Link
                key={dept.slug}
                to={`/services?category=${dept.categories[0] ?? ''}`}
                className="card block p-5 transition-shadow hover:shadow-md"
              >
                <h3 className="font-display text-lg leading-tight font-bold text-royal-green">{dept.name}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink/75">{dept.description}</p>
                <p className="mt-3 text-xs font-semibold text-royal-burgundy">View services →</p>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* News */}
      <section className="container-page pb-14">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="kicker text-royal-green">News</p>
            <h2 className="mt-2 font-display text-3xl font-bold text-royal-burgundy sm:text-4xl">Latest announcements</h2>
          </div>
          <Link to="/news" className="btn-outline btn-sm">
            All news
          </Link>
        </div>
        {!content ? (
          <Spinner label="Loading news…" />
        ) : (
          <div className="grid gap-5 md:grid-cols-3">
            {news.map((item) => (
              <article key={item.slug} className="card flex h-full flex-col p-5">
                <p className="text-xs text-muted">
                  {item.department} · {item.date}
                </p>
                <h3 className="mt-1 font-display text-lg leading-tight font-bold text-royal-burgundy">{item.title}</h3>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-ink/75">{item.summary}</p>
                <Link to={`/news/${item.slug}`} className="btn-outline btn-sm mt-4 self-start">
                  Read more
                </Link>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
