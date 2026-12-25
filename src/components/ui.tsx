import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { STATUS_META, LEVEL_LABELS } from '../lib/format';

/** Official flag of the Kingdom of Eelam. Never redrawn, recoloured or stretched. */
export const FLAG_SRC = '/assets/kingdom-of-eelam-flag.png';

export function Flag({ className = 'h-10 w-auto', alt = 'Official flag of the Kingdom of Eelam' }: { className?: string; alt?: string }) {
  return <img src={FLAG_SRC} alt={alt} className={`object-contain ${className}`} decoding="async" />;
}

export function StatusBadge({ status, className = '' }: { status: string; className?: string }) {
  const meta = STATUS_META[status] ?? { label: status, className: 'bg-parchment text-ink border border-line', dot: 'bg-muted' };
  return (
    <span className={`badge ${meta.className} ${className}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} aria-hidden="true" />
      {meta.label}
    </span>
  );
}

export function LevelBadge({ level }: { level: number }) {
  const styles: Record<number, string> = {
    1: 'bg-parchment text-ink/75 border border-line',
    2: 'bg-royal-green-tint text-royal-green-dark border border-royal-green/25',
    3: 'bg-royal-gold-tint text-royal-gold-dark border border-royal-gold/60',
    4: 'bg-royal-burgundy text-white',
  };
  return (
    <span className={`badge ${styles[level] ?? styles[1]}`}>
      <span className="opacity-70">Level {level}</span>
      <span>{LEVEL_LABELS[level] ?? 'Applicant'}</span>
    </span>
  );
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-12 text-sm text-muted" role="status">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-royal-green/25 border-t-royal-green" aria-hidden="true" />
      {label}
    </div>
  );
}

export function ErrorBanner({ message, details }: { message: string; details?: unknown }) {
  const list = Array.isArray(details) ? (details as { message?: string }[]) : null;
  return (
    <div role="alert" className="rounded-lg border border-royal-burgundy/30 bg-royal-burgundy-tint px-4 py-3 text-sm text-royal-burgundy">
      <p className="font-semibold">{message}</p>
      {list && list.length > 0 && (
        <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-royal-burgundy/90">
          {list.map((item, index) => (
            <li key={index}>{item.message ?? JSON.stringify(item)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SuccessBanner({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="rounded-lg border border-royal-green/25 bg-royal-green-tint px-4 py-3 text-sm text-royal-green-dark">
      {children}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line bg-parchment/40 px-6 py-10 text-center">
      <p className="font-display text-lg font-bold text-royal-burgundy">{title}</p>
      {children && <div className="mt-1.5 text-sm text-muted">{children}</div>}
    </div>
  );
}

export function PageHeader({
  kicker,
  title,
  description,
  actions,
}: {
  kicker?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-3xl">
        {kicker && <p className="kicker text-royal-green">{kicker}</p>}
        <h1 className="mt-1 font-display text-3xl font-bold text-royal-burgundy sm:text-4xl">{title}</h1>
        {description && <div className="mt-2 text-sm leading-relaxed text-muted sm:text-base">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function InfoNote({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-royal-gold/60 bg-royal-gold-tint px-4 py-3 text-sm text-ink/90">
      <div className="flex gap-2.5">
        <span aria-hidden="true" className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-royal-gold font-display text-xs font-bold text-ink">
          i
        </span>
        <div>{children}</div>
      </div>
    </div>
  );
}

export function SignInRequired({ message = 'Please sign in with Discord to view this page.' }: { message?: string }) {
  return (
    <div className="card mx-auto max-w-lg p-8 text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-royal-green-tint">
        <Flag className="h-8 w-auto" />
      </div>
      <h1 className="font-display text-2xl font-bold text-royal-burgundy">Sign in required</h1>
      <p className="mt-2 text-sm text-muted">{message}</p>
      <Link to="/login" className="btn-gold mt-5">
        Login with Discord
      </Link>
    </div>
  );
}
