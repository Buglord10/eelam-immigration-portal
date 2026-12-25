// Default policy configuration. These values are only *defaults*: they are copied
// into the `settings` table on first use and can then be changed by the King /
// Super Administrator in Admin -> Settings. Nothing in the application logic
// hardcodes who qualifies, how long a visa lasts, or which role is assigned.

export type ServiceCategory = 'citizenship' | 'visa' | 'residency';

export type QuestionType =
  | 'text'
  | 'textarea'
  | 'select'
  | 'checkbox'
  | 'number'
  | 'date'
  | 'discord'
  | 'minecraft'
  | 'file';

export interface QuestionDef {
  key: string;
  label: string;
  type: QuestionType;
  required: boolean;
  options?: string[];
  help?: string;
  max_length?: number;
}

export interface ServiceDef {
  code: string;
  category: ServiceCategory;
  name: string;
  summary: string;
  description: string;
  active: boolean;
  order: number;
  /** Minimum officer level that may decide this application (2 = officer, 3 = senior officer). */
  min_reviewer_level: number;
  /** Validity for visas / work permits in days. `null` for citizenship and residency. */
  validity_days: number | null;
  /** Upper bound an officer may set when approving this service. */
  max_validity_days: number | null;
  renewal_allowed: boolean;
  /** Validity used when a renewal is approved (falls back to validity_days when null). */
  renewal_validity_days: number | null;
  /** Review interval for residency records in months (null when not applicable). */
  review_period_months: number | null;
  /** Key in discord_role_mappings that is granted when this service is approved. */
  role_key: string | null;
  /** Document type created when the application is approved. */
  document_type: string;
  eligibility: string[];
  conditions: string[];
  questions: QuestionDef[];
}

export interface ExpirySettings {
  /** Days before expiry on which a reminder is sent. */
  reminder_days: number[];
  /** Maximum automatic attempts for a Discord sync job. */
  sync_max_attempts: number;
  /** Retry delay in seconds after a failed sync attempt (multiplied by the attempt number). */
  sync_retry_seconds: number;
  /** Maximum attempts for a Discord direct message. */
  dm_max_attempts: number;
  /** Days a requested additional information stays open before officers may decide anyway. */
  info_request_days: number;
}

const declaration: QuestionDef = {
  key: 'declaration',
  label: 'I declare that the information in this application is true and complete to the best of my knowledge.',
  type: 'checkbox',
  required: true,
};

const identityQuestions: QuestionDef[] = [
  { key: 'full_name', label: 'Full name (as it should appear on official documents)', type: 'text', required: true, max_length: 120 },
  { key: 'minecraft_username', label: 'Minecraft username', type: 'minecraft', required: true, max_length: 32, help: 'Filled from your profile. You can change it here for this application.' },
  { key: 'discord_account', label: 'Discord account', type: 'discord', required: true, help: 'Taken from the Discord account you signed in with.' },
];

export const DEFAULT_SERVICES: ServiceDef[] = [
  // ------------------------------------------------------------------ Citizenship
  {
    code: 'citizenship_founding',
    category: 'citizenship',
    name: 'Founding Citizenship',
    summary: 'For the people who helped build the Kingdom of Eelam and its first institutions.',
    description:
      'Founding Citizenship recognises players who took part in the founding of the Kingdom of Eelam. A Senior Immigration Officer or the King reviews every application.',
    active: true,
    order: 1,
    min_reviewer_level: 3,
    validity_days: null,
    max_validity_days: null,
    renewal_allowed: false,
    renewal_validity_days: null,
    review_period_months: null,
    role_key: 'citizen',
    document_type: 'citizenship_certificate',
    eligibility: [
      'You took part in founding or building the Kingdom of Eelam.',
      'You accept the Constitution and the laws of the Kingdom.',
      'A Senior Immigration Officer or the King confirms your contribution.',
    ],
    conditions: [
      'Citizenship is permanent. It is never removed when a visa or permit expires.',
      'Citizens must follow the laws of the Kingdom and act in good faith.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'reason', label: 'Reason for applying', type: 'textarea', required: true, max_length: 2000 },
      { key: 'previous_involvement', label: 'Previous involvement in the Kingdom', type: 'textarea', required: true, max_length: 2000, help: 'Describe your role in the founding, building or early government of the Kingdom.' },
      { key: 'supporting_info', label: 'Supporting information', type: 'textarea', required: false, max_length: 3000 },
      declaration,
    ],
  },
  {
    code: 'citizenship_standard',
    category: 'citizenship',
    name: 'Standard Citizenship',
    summary: 'The normal route to citizenship for established residents.',
    description:
      'Standard Citizenship is for players who have lived in the Kingdom as permanent residents, have a clean record and can show a clear connection to the Kingdom.',
    active: true,
    order: 2,
    min_reviewer_level: 2,
    validity_days: null,
    max_validity_days: null,
    renewal_allowed: false,
    renewal_validity_days: null,
    review_period_months: null,
    role_key: 'citizen',
    document_type: 'citizenship_certificate',
    eligibility: [
      'You hold or held Permanent Residency in the Kingdom.',
      'You have not been convicted of a serious offence in the Kingdom.',
      'You can show a clear connection to the Kingdom and its community.',
    ],
    conditions: [
      'Citizenship is permanent. It is never removed when a visa or permit expires.',
      'Citizens must follow the laws of the Kingdom and act in good faith.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'residency_history', label: 'Your residency history in the Kingdom', type: 'textarea', required: true, max_length: 2000, help: 'When did you become a resident, and what have you done since?' },
      { key: 'reason', label: 'Reason for applying', type: 'textarea', required: true, max_length: 2000 },
      { key: 'previous_involvement', label: 'Previous involvement in the Kingdom', type: 'textarea', required: true, max_length: 2000 },
      { key: 'supporting_info', label: 'Supporting information', type: 'textarea', required: false, max_length: 3000 },
      declaration,
    ],
  },
  {
    code: 'citizenship_naturalisation',
    category: 'citizenship',
    name: 'Naturalisation',
    summary: 'Citizenship by naturalisation after long-term residence and good conduct.',
    description:
      'Naturalisation is for long-term residents who wish to become citizens. The applicant shows good character, knowledge of the Kingdom and a commitment to its laws. A Senior Immigration Officer decides.',
    active: true,
    order: 3,
    min_reviewer_level: 3,
    validity_days: null,
    max_validity_days: null,
    renewal_allowed: false,
    renewal_validity_days: null,
    review_period_months: null,
    role_key: 'citizen',
    document_type: 'citizenship_certificate',
    eligibility: [
      'You have lived in the Kingdom for a long period as a resident.',
      'You are of good character and have no serious offences on record.',
      'You know the laws, values and institutions of the Kingdom.',
      'You are ready to take the oath of citizenship.',
    ],
    conditions: [
      'Citizenship is permanent. It is never removed when a visa or permit expires.',
      'Citizens must follow the laws of the Kingdom and act in good faith.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'residency_history', label: 'Your residency history in the Kingdom', type: 'textarea', required: true, max_length: 2000 },
      { key: 'reason', label: 'Reason for applying', type: 'textarea', required: true, max_length: 2000 },
      { key: 'previous_involvement', label: 'Previous involvement in the Kingdom', type: 'textarea', required: true, max_length: 2000 },
      { key: 'knowledge_of_kingdom', label: 'What do you know about the Kingdom of Eelam, its laws and its institutions?', type: 'textarea', required: true, max_length: 2000 },
      { key: 'supporting_info', label: 'Supporting information', type: 'textarea', required: false, max_length: 3000 },
      declaration,
    ],
  },
  {
    code: 'citizenship_special',
    category: 'citizenship',
    name: 'Special Grant of Citizenship',
    summary: 'A discretionary grant for exceptional service to the Kingdom.',
    description:
      'The King or a Senior Immigration Officer may grant citizenship for exceptional service, extraordinary merit or other special circumstances. Not every applicant will qualify.',
    active: true,
    order: 4,
    min_reviewer_level: 3,
    validity_days: null,
    max_validity_days: null,
    renewal_allowed: false,
    renewal_validity_days: null,
    review_period_months: null,
    role_key: 'citizen',
    document_type: 'citizenship_certificate',
    eligibility: [
      'You have given exceptional service to the Kingdom, or there are other special circumstances.',
      'A Senior Immigration Officer or the King supports the grant.',
    ],
    conditions: [
      'Citizenship is permanent. It is never removed when a visa or permit expires.',
      'Citizens must follow the laws of the Kingdom and act in good faith.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'reason', label: 'Reason for applying', type: 'textarea', required: true, max_length: 2000 },
      { key: 'previous_involvement', label: 'Previous involvement in the Kingdom', type: 'textarea', required: true, max_length: 2000 },
      { key: 'supporting_info', label: 'Supporting information', type: 'textarea', required: false, max_length: 3000 },
      declaration,
    ],
  },

  // ------------------------------------------------------------------ Visas
  {
    code: 'visa_visitor',
    category: 'visa',
    name: 'Visitor Visa',
    summary: 'Short stay for tourism, family visits and sightseeing.',
    description: 'A Visitor Visa allows a short stay in the Kingdom for tourism, family visits and sightseeing.',
    active: true,
    order: 10,
    min_reviewer_level: 2,
    validity_days: 14,
    max_validity_days: 30,
    renewal_allowed: true,
    renewal_validity_days: 14,
    review_period_months: null,
    role_key: 'visitor',
    document_type: 'visitor_visa',
    eligibility: [
      'You plan a short visit to the Kingdom.',
      'You have a place to stay for the length of your visit.',
      'You will leave the Kingdom when your visa expires.',
    ],
    conditions: [
      'You must leave the Kingdom when the visa expires.',
      'You must not work, trade or run a business while on a Visitor Visa.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'purpose_of_visit', label: 'Purpose of your visit', type: 'textarea', required: true, max_length: 1000 },
      { key: 'intended_arrival_date', label: 'Intended arrival date', type: 'date', required: true },
      { key: 'intended_departure_date', label: 'Intended departure date', type: 'date', required: true },
      { key: 'accommodation', label: 'Where will you stay?', type: 'text', required: false, max_length: 300 },
      { key: 'supporting_info', label: 'Supporting information', type: 'textarea', required: false, max_length: 2000 },
      declaration,
    ],
  },
  {
    code: 'visa_business',
    category: 'visa',
    name: 'Business Visa',
    summary: 'For trade, commerce and business visits to the Kingdom.',
    description: 'A Business Visa allows travel to the Kingdom for trade, commerce, negotiations and business visits.',
    active: true,
    order: 11,
    min_reviewer_level: 2,
    validity_days: 30,
    max_validity_days: 90,
    renewal_allowed: true,
    renewal_validity_days: 30,
    review_period_months: null,
    role_key: 'business_visitor',
    document_type: 'business_visa',
    eligibility: [
      'You represent a business, or you trade in your own name.',
      'You can describe the business purpose of your visit.',
      'You will leave the Kingdom when your visa expires.',
    ],
    conditions: [
      'You may carry out business activities that match the purpose you gave.',
      'You must leave the Kingdom when the visa expires.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'business_name', label: 'Business or organisation name', type: 'text', required: true, max_length: 200 },
      { key: 'business_activity', label: 'Nature of your business', type: 'textarea', required: true, max_length: 1000 },
      { key: 'purpose', label: 'Purpose of your business visit', type: 'textarea', required: true, max_length: 1000 },
      { key: 'intended_arrival_date', label: 'Intended arrival date', type: 'date', required: true },
      { key: 'intended_departure_date', label: 'Intended departure date', type: 'date', required: true },
      { key: 'supporting_info', label: 'Supporting information', type: 'textarea', required: false, max_length: 2000 },
      declaration,
    ],
  },
  {
    code: 'visa_diplomatic',
    category: 'visa',
    name: 'Diplomatic Visa',
    summary: 'For accredited diplomats and official representatives.',
    description:
      'A Diplomatic Visa is issued to accredited diplomats, consular officials and official representatives of a foreign government or recognised body. A Senior Immigration Officer decides.',
    active: true,
    order: 12,
    min_reviewer_level: 3,
    validity_days: 90,
    max_validity_days: 180,
    renewal_allowed: true,
    renewal_validity_days: 90,
    review_period_months: null,
    role_key: 'diplomat',
    document_type: 'diplomatic_visa',
    eligibility: [
      'You are an accredited diplomat or official representative.',
      'Your mission or government supports your posting to the Kingdom.',
    ],
    conditions: [
      'You must respect the laws of the Kingdom and the scope of your posting.',
      'You must leave the Kingdom when the visa expires, unless it is renewed.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'represented_entity', label: 'Government, mission or organisation you represent', type: 'text', required: true, max_length: 200 },
      { key: 'diplomatic_title', label: 'Your diplomatic title or role', type: 'text', required: true, max_length: 200 },
      { key: 'purpose', label: 'Purpose of your posting', type: 'textarea', required: true, max_length: 1000 },
      { key: 'intended_arrival_date', label: 'Intended arrival date', type: 'date', required: true },
      { key: 'intended_departure_date', label: 'Intended departure date', type: 'date', required: true },
      { key: 'supporting_info', label: 'Supporting information', type: 'textarea', required: false, max_length: 2000 },
      declaration,
    ],
  },
  {
    code: 'work_permit',
    category: 'visa',
    name: 'Work Permit',
    summary: 'Authorisation to work in the Kingdom for an approved employer or trade.',
    description:
      'A Work Permit allows you to live in the Kingdom and work for the employer or trade named in your application. A work authorisation record is issued with the permit.',
    active: true,
    order: 13,
    min_reviewer_level: 2,
    validity_days: 60,
    max_validity_days: 180,
    renewal_allowed: true,
    renewal_validity_days: 60,
    review_period_months: null,
    role_key: 'authorised_worker',
    document_type: 'work_permit',
    eligibility: [
      'You have an employer or a trade in the Kingdom that needs your work.',
      'You are old enough to work under the laws of the Kingdom.',
      'You will leave the Kingdom when your permit expires, unless it is renewed.',
    ],
    conditions: [
      'You may only work for the employer or trade named in this permit.',
      'You must leave the Kingdom when the permit expires.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'employer_name', label: 'Employer or trade name', type: 'text', required: true, max_length: 200 },
      { key: 'job_title', label: 'Job title or role', type: 'text', required: true, max_length: 200 },
      { key: 'work_description', label: 'Describe the work you will do', type: 'textarea', required: true, max_length: 1500 },
      { key: 'start_date', label: 'Planned start date', type: 'date', required: true },
      { key: 'supporting_info', label: 'Supporting information', type: 'textarea', required: false, max_length: 2000 },
      declaration,
    ],
  },

  // ------------------------------------------------------------------ Residency
  {
    code: 'permanent_residency',
    category: 'residency',
    name: 'Permanent Residency',
    summary: 'Long-term residence rights and the path to Standard Citizenship.',
    description:
      'Permanent Residency allows you to live in the Kingdom without a temporary visa. Residency records are reviewed at the interval set by the Authority.',
    active: true,
    order: 20,
    min_reviewer_level: 3,
    validity_days: null,
    max_validity_days: null,
    renewal_allowed: true,
    renewal_validity_days: null,
    review_period_months: 24,
    role_key: 'permanent_resident',
    document_type: 'permanent_residency_certificate',
    eligibility: [
      'You have lived in the Kingdom on valid visas for a long period.',
      'You have a clean immigration record.',
      'You can support yourself in the Kingdom.',
      'You intend to make the Kingdom your home.',
    ],
    conditions: [
      'Permanent residents must follow the laws of the Kingdom.',
      'Residency is reviewed at the interval set by the Authority. The Authority will contact you before your review is due.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'residence_history', label: 'Your history of residence in the Kingdom', type: 'textarea', required: true, max_length: 2000, help: 'List your previous visas, permits and the time you spent in the Kingdom.' },
      { key: 'reason', label: 'Reason for applying for Permanent Residency', type: 'textarea', required: true, max_length: 2000 },
      { key: 'supporting_info', label: 'Supporting information', type: 'textarea', required: false, max_length: 3000 },
      declaration,
    ],
  },
];

export const DEFAULT_EXPIRY_SETTINGS: ExpirySettings = {
  reminder_days: [7, 2],
  sync_max_attempts: 5,
  sync_retry_seconds: 300,
  dm_max_attempts: 3,
  info_request_days: 7,
};

export const ROLE_MAPPING_KEYS = [
  'citizen',
  'permanent_resident',
  'visitor',
  'business_visitor',
  'diplomat',
  'authorised_worker',
  'immigration_officer',
] as const;

export type RoleMappingKey = (typeof ROLE_MAPPING_KEYS)[number];

export const VISA_DOCUMENT_TYPE: Record<string, string> = {
  visitor: 'visitor_visa',
  business: 'business_visa',
  diplomatic: 'diplomatic_visa',
  work_permit: 'work_permit',
};

export const CITIZENSHIP_ROUTE_LABEL: Record<string, string> = {
  citizenship_founding: 'Founding Citizenship',
  citizenship_standard: 'Standard Citizenship',
  citizenship_naturalisation: 'Naturalisation',
  citizenship_special: 'Special Grant of Citizenship',
};

/** Status labels shared by the API responses and the frontend. */
export const APPLICATION_STATUSES = [
  'draft',
  'submitted',
  'under_review',
  'additional_info_required',
  'approved',
  'rejected',
  'expired',
  'withdrawn',
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  under_review: 'Under Review',
  additional_info_required: 'Additional Information Required',
  approved: 'Approved',
  rejected: 'Rejected',
  expired: 'Expired',
  withdrawn: 'Withdrawn',
};

export const LEVEL_LABELS: Record<number, string> = {
  1: 'Applicant',
  2: 'Immigration Officer',
  3: 'Senior Immigration Officer',
  4: 'King / Super Administrator',
};

export const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  citizenship_certificate: 'Certificate of Citizenship',
  visitor_visa: 'Visitor Visa',
  business_visa: 'Business Visa',
  diplomatic_visa: 'Diplomatic Visa',
  work_permit: 'Work Permit',
  permanent_residency_certificate: 'Certificate of Permanent Residency',
};
