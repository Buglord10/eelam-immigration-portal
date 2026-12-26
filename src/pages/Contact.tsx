import { PageHeader, Spinner } from '../components/ui';
import { usePublicContent } from '../lib/usePublicContent';

export default function Contact() {
  const { content, error } = usePublicContent();

  return (
    <div className="container-page py-10">
      <PageHeader
        kicker="Contact"
        title="Contact the Government"
        description="Most services can be completed online. For questions about an application, open it in your dashboard and reply there. For everything else, use the details below."
      />

      {error && (
        <div role="alert" className="rounded-lg border border-royal-burgundy/30 bg-royal-burgundy-tint px-4 py-3 text-sm text-royal-burgundy">
          The office list could not be loaded. Please refresh the page.
        </div>
      )}
      {!content && !error && <Spinner label="Loading offices…" />}

      {content && (
        <div className="space-y-8">
          <section className="hero-pattern overflow-hidden rounded-2xl p-7 text-ivory sm:p-9">
            <p className="kicker text-royal-gold">General enquiries</p>
            <h2 className="mt-2 font-display text-2xl font-bold text-white sm:text-3xl">Government Information Service</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ivory/80">
              The Information Service helps you find the right service and department. It cannot decide applications or change a decision.
            </p>
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg bg-white/10 p-4 ring-1 ring-white/15">
                <p className="text-[10px] font-bold tracking-widest text-royal-gold uppercase">Email</p>
                <a href="mailto:government@kingdom-of-eelam.example" className="mt-1 block text-sm font-semibold break-all text-white underline decoration-royal-gold/60 underline-offset-4">
                  government@kingdom-of-eelam.example
                </a>
              </div>
              <div className="rounded-lg bg-white/10 p-4 ring-1 ring-white/15">
                <p className="text-[10px] font-bold tracking-widest text-royal-gold uppercase">Discord</p>
                <p className="mt-1 text-sm font-semibold text-white">Official Kingdom of Eelam server</p>
                <p className="text-xs text-ivory/70">Ask in the public information channel</p>
              </div>
              <div className="rounded-lg bg-white/10 p-4 ring-1 ring-white/15">
                <p className="text-[10px] font-bold tracking-widest text-royal-gold uppercase">Post</p>
                <p className="mt-1 text-sm font-semibold text-white">Government Offices</p>
                <p className="text-xs text-ivory/70">Royal Capital, Kingdom of Eelam</p>
              </div>
            </div>
          </section>

          <section>
            <h2 className="mb-4 font-display text-2xl font-bold text-royal-burgundy">Public offices</h2>
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {content.offices.map((office) => (
                <article key={office.name} className="card flex h-full flex-col p-5">
                  <p className="text-[11px] font-bold tracking-wider text-royal-green uppercase">{office.department}</p>
                  <h3 className="mt-1 font-display text-lg leading-tight font-bold text-royal-burgundy">{office.name}</h3>
                  <dl className="mt-3 space-y-1.5 text-sm text-ink/75">
                    <div>
                      <dt className="inline font-semibold text-ink">Address: </dt>
                      <dd className="inline">{office.address}</dd>
                    </div>
                    <div>
                      <dt className="inline font-semibold text-ink">Hours: </dt>
                      <dd className="inline">{office.hours}</dd>
                    </div>
                    <div>
                      <dt className="inline font-semibold text-ink">Email: </dt>
                      <dd className="inline">
                        <a href={`mailto:${office.email}`} className="font-semibold break-all text-royal-green underline underline-offset-2">
                          {office.email}
                        </a>
                      </dd>
                    </div>
                  </dl>
                </article>
              ))}
            </div>
          </section>

          <section className="card p-5 text-sm text-ink/75">
            <p className="font-semibold text-ink">Protect your account</p>
            <p className="mt-1">
              The Government never asks for your Discord password, token or verification code. Officers only contact you through your dashboard and official notices.
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
