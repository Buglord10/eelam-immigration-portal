export interface StatusMeta {
  label: string;
  className: string;
  dot: string;
}

export const STATUS_META: Record<string, StatusMeta> = {
  draft: { label: 'Draft', className: 'bg-parchment text-ink/80 border border-line', dot: 'bg-muted' },
  submitted: { label: 'Submitted', className: 'bg-royal-green-tint text-royal-green-dark border border-royal-green/20', dot: 'bg-royal-green' },
  under_review: { label: 'Under Review', className: 'bg-royal-gold-tint text-royal-gold-dark border border-royal-gold/50', dot: 'bg-royal-gold' },
  additional_info_required: {
    label: 'Additional Information Required',
    className: 'bg-royal-orange-tint text-royal-orange-dark border border-royal-orange/40',
    dot: 'bg-royal-orange',
  },
  approved: { label: 'Approved', className: 'bg-royal-green text-white', dot: 'bg-white' },
  rejected: { label: 'Rejected', className: 'bg-royal-burgundy-tint text-royal-burgundy border border-royal-burgundy/25', dot: 'bg-royal-burgundy' },
  expired: { label: 'Expired', className: 'bg-parchment text-muted border border-line line-through decoration-muted/50', dot: 'bg-muted' },
  withdrawn: { label: 'Withdrawn', className: 'bg-parchment text-muted border border-line', dot: 'bg-muted' },
  valid: { label: 'Valid', className: 'bg-royal-green text-white', dot: 'bg-white' },
  superseded: { label: 'Superseded', className: 'bg-parchment text-muted border border-line', dot: 'bg-muted' },
  revoked: { label: 'Revoked', className: 'bg-royal-burgundy-tint text-royal-burgundy border border-royal-burgundy/25', dot: 'bg-royal-burgundy' },
  active: { label: 'Active', className: 'bg-royal-green text-white', dot: 'bg-white' },
  done: { label: 'Done', className: 'bg-royal-green-tint text-royal-green-dark border border-royal-green/20', dot: 'bg-royal-green' },
  pending: { label: 'Pending', className: 'bg-royal-gold-tint text-royal-gold-dark border border-royal-gold/50', dot: 'bg-royal-gold' },
  processing: { label: 'Processing', className: 'bg-royal-gold-tint text-royal-gold-dark border border-royal-gold/50', dot: 'bg-royal-gold' },
  failed: { label: 'Failed', className: 'bg-royal-burgundy-tint text-royal-burgundy border border-royal-burgundy/25', dot: 'bg-royal-burgundy' },
  synced: { label: 'Synced', className: 'bg-royal-green-tint text-royal-green-dark border border-royal-green/20', dot: 'bg-royal-green' },
  not_required: { label: 'No sync needed', className: 'bg-parchment text-muted border border-line', dot: 'bg-muted' },
  none: { label: 'None', className: 'bg-parchment text-muted border border-line', dot: 'bg-muted' },
};

export const STATUS_ORDER = ['draft', 'submitted', 'under_review', 'additional_info_required', 'approved', 'rejected', 'expired', 'withdrawn'];

export const LEVEL_LABELS: Record<number, string> = {
  1: 'Citizen',
  2: 'Officer',
  3: 'Senior Officer',
  4: 'King / Super Administrator',
};

export const CATEGORY_LABELS: Record<string, string> = {
  citizenship: 'Citizenship',
  visa: 'Visas and Work Permits',
  residency: 'Permanent Residency',
  civil: 'Civil Registry',
  business: 'Business and Trade',
  land: 'Land and Property',
  health: 'Health',
  education: 'Education',
  transport: 'Transport and Licensing',
};

export const CATEGORY_ORDER: string[] = [
  'civil',
  'business',
  'land',
  'health',
  'education',
  'transport',
  'citizenship',
  'visa',
  'residency',
];

/** The public body that issues a service, used for display on service cards. */
export const CATEGORY_AUTHORITY: Record<string, string> = {
  citizenship: 'Immigration and Citizenship Authority',
  visa: 'Immigration and Citizenship Authority',
  residency: 'Immigration and Citizenship Authority',
  civil: 'Civil Registry Office',
  business: 'Ministry of Trade and Industry',
  land: 'Land and Property Registry',
  health: 'Ministry of Health',
  education: 'Ministry of Education',
  transport: 'Department of Transport and Licensing',
};

export function serviceAuthority(service: { category: string; authority?: string }): string {
  const explicit = service.authority?.trim();
  if (explicit) return explicit;
  return CATEGORY_AUTHORITY[service.category] ?? 'Government of the Kingdom of Eelam';
}

export const EVENT_LABELS: Record<string, string> = {
  created: 'Application created',
  submitted: 'Application submitted',
  review_started: 'Review started',
  info_requested: 'Additional information requested',
  info_submitted: 'Additional information received',
  approved: 'Application approved',
  rejected: 'Application rejected',
  withdrawn: 'Application withdrawn',
};

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  return formatDate(iso);
}

/** Whole days from now until `iso` (negative when in the past). */
export function daysUntil(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const diff = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(diff)) return null;
  return Math.ceil(diff / 86400000);
}

export function fieldLabel(key: string): string {
  return key
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}
