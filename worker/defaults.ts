// Default policy configuration. These values are only *defaults*: they are copied
// into the `settings` table on first use and can then be changed by the King /
// Super Administrator in Admin -> Settings. Nothing in the application logic
// hardcodes who qualifies, how long a visa lasts, or which role is assigned.

export type ServiceCategory =
  | 'citizenship'
  | 'visa'
  | 'residency'
  | 'civil'
  | 'business'
  | 'land'
  | 'health'
  | 'education'
  | 'transport';

/** Categories handled by the Immigration and Citizenship Authority. */
export const IMMIGRATION_CATEGORIES: readonly ServiceCategory[] = ['citizenship', 'visa', 'residency'];

/** The public body that issues decisions and documents for each category. */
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

export function isImmigrationCategory(category: string): boolean {
  return (IMMIGRATION_CATEGORIES as readonly string[]).includes(category);
}

/** Issuing body for a service: explicit override, else the body of its category. */
export function authorityOf(service: Pick<ServiceDef, 'category' | 'authority'>): string {
  const explicit = service.authority?.trim();
  if (explicit) return explicit;
  return CATEGORY_AUTHORITY[service.category] ?? 'Government of the Kingdom of Eelam';
}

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
  /** Public body that issues the decision and document. Defaults to the body of the category. */
  authority?: string;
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

  // ------------------------------------------------------------------ Civil Registry
  {
    code: 'civil_birth_certificate',
    category: 'civil',
    name: 'Birth Certificate',
    summary: 'Register a birth in the Kingdom and receive an official birth certificate.',
    description:
      'The Civil Registry Office records every birth in the Kingdom of Eelam. Use this service to register a birth and receive an official Birth Certificate with a QR code that anyone can verify.',
    active: true,
    order: 30,
    min_reviewer_level: 2,
    validity_days: null,
    max_validity_days: null,
    renewal_allowed: false,
    renewal_validity_days: null,
    review_period_months: null,
    role_key: null,
    document_type: 'birth_certificate',
    eligibility: [
      'The birth happened in the Kingdom of Eelam, or one parent is a citizen of the Kingdom.',
      'You are the person named on the certificate, a parent or a legal guardian.',
      'You can give the date and place of birth.',
    ],
    conditions: [
      'A birth certificate is a permanent record. It is never removed.',
      'Only true and complete information may be given to the Civil Registry Office.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'date_of_birth', label: 'Date of birth', type: 'date', required: true },
      { key: 'place_of_birth', label: 'Place of birth (town or district)', type: 'text', required: true, max_length: 200 },
      { key: 'parent_names', label: 'Full names of parents or guardians', type: 'text', required: true, max_length: 300 },
      { key: 'supporting_info', label: 'Supporting information', type: 'textarea', required: false, max_length: 2000 },
      declaration,
    ],
  },
  {
    code: 'civil_marriage_certificate',
    category: 'civil',
    name: 'Marriage Certificate',
    summary: 'Register a marriage and receive an official marriage certificate.',
    description:
      'The Civil Registry Office records marriages in the Kingdom of Eelam. Both partners must agree to the registration. The certificate is issued after an officer checks the details.',
    active: true,
    order: 31,
    min_reviewer_level: 2,
    validity_days: null,
    max_validity_days: null,
    renewal_allowed: false,
    renewal_validity_days: null,
    review_period_months: null,
    role_key: null,
    document_type: 'marriage_certificate',
    eligibility: [
      'The marriage took place in the Kingdom of Eelam.',
      'Both partners agree to the registration.',
      'Neither partner is already married to another person.',
    ],
    conditions: [
      'A marriage certificate is a permanent record. It is never removed.',
      'Only true and complete information may be given to the Civil Registry Office.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'partner_full_name', label: 'Full name of your partner', type: 'text', required: true, max_length: 120 },
      { key: 'partner_minecraft_username', label: 'Minecraft username of your partner', type: 'text', required: true, max_length: 32 },
      { key: 'marriage_date', label: 'Date of the marriage', type: 'date', required: true },
      { key: 'place_of_marriage', label: 'Place of the marriage (town or district)', type: 'text', required: true, max_length: 200 },
      { key: 'supporting_info', label: 'Supporting information', type: 'textarea', required: false, max_length: 2000 },
      declaration,
    ],
  },
  {
    code: 'civil_name_change',
    category: 'civil',
    name: 'Name Change Certificate',
    summary: 'Record a change of name in the Civil Registry.',
    description:
      'Use this service to record a change of name. The Civil Registry Office updates the register and issues a Name Change Certificate that shows your previous name and your new name.',
    active: true,
    order: 32,
    min_reviewer_level: 2,
    validity_days: null,
    max_validity_days: null,
    renewal_allowed: false,
    renewal_validity_days: null,
    review_period_months: null,
    role_key: null,
    document_type: 'name_change_certificate',
    eligibility: [
      'You are changing your own name, or the name of a child for whom you are the legal guardian.',
      'You have a lawful reason for the change.',
    ],
    conditions: [
      'A name change certificate is a permanent record. It is never removed.',
      'The change applies from the date the officer approves this application.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'previous_full_name', label: 'Your previous full name', type: 'text', required: true, max_length: 120 },
      { key: 'reason', label: 'Reason for the name change', type: 'textarea', required: true, max_length: 1000 },
      { key: 'supporting_info', label: 'Supporting information', type: 'textarea', required: false, max_length: 2000 },
      declaration,
    ],
  },

  // ------------------------------------------------------------------ Business and Trade
  {
    code: 'business_registration',
    category: 'business',
    name: 'Business Registration',
    summary: 'Register a new business or organisation in the Kingdom.',
    description:
      'The Ministry of Trade and Industry keeps the register of businesses in the Kingdom of Eelam. On approval, your business is added to the register and you receive a Business Registration Certificate.',
    active: true,
    order: 40,
    min_reviewer_level: 2,
    validity_days: null,
    max_validity_days: null,
    renewal_allowed: false,
    renewal_validity_days: null,
    review_period_months: null,
    role_key: null,
    document_type: 'business_registration_certificate',
    eligibility: [
      'The business operates in the Kingdom of Eelam.',
      'You are an owner or an authorised representative of the business.',
      'The business activity is lawful in the Kingdom.',
    ],
    conditions: [
      'A business registration is permanent while the business continues to operate.',
      'The Ministry may request more information at any time.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'business_name', label: 'Business or organisation name', type: 'text', required: true, max_length: 200 },
      {
        key: 'business_type',
        label: 'Type of business',
        type: 'select',
        required: true,
        options: ['Sole trader', 'Partnership', 'Company', 'Cooperative', 'Non-profit organisation'],
      },
      { key: 'business_activity', label: 'Nature of the business', type: 'textarea', required: true, max_length: 1500 },
      { key: 'business_address', label: 'Address of the main premises', type: 'text', required: true, max_length: 250 },
      { key: 'supporting_info', label: 'Supporting information', type: 'textarea', required: false, max_length: 2000 },
      declaration,
    ],
  },
  {
    code: 'trade_licence',
    category: 'business',
    name: 'Trade Licence',
    summary: 'Annual licence to trade in the Kingdom. Valid for one year.',
    description:
      'A Trade Licence allows a registered business to trade in the Kingdom of Eelam for one year. Renew it from your dashboard before it expires.',
    active: true,
    order: 41,
    min_reviewer_level: 2,
    validity_days: 365,
    max_validity_days: 365,
    renewal_allowed: true,
    renewal_validity_days: 365,
    review_period_months: null,
    role_key: null,
    document_type: 'trade_licence',
    eligibility: [
      'The business holds a valid Business Registration Certificate.',
      'The business activity matches the registration.',
    ],
    conditions: [
      'The licence is valid until the expiry date shown on it.',
      'Trading stops when the licence expires, unless it is renewed.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'business_name', label: 'Registered business name', type: 'text', required: true, max_length: 200 },
      { key: 'registration_number', label: 'Business registration number (if known)', type: 'text', required: false, max_length: 80 },
      { key: 'trade_activity', label: 'Describe the trade you will carry out', type: 'textarea', required: true, max_length: 1500 },
      { key: 'premises_address', label: 'Address of the trading premises', type: 'text', required: true, max_length: 250 },
      declaration,
    ],
  },

  // ------------------------------------------------------------------ Land and Property
  {
    code: 'land_title_search',
    category: 'land',
    name: 'Land Title Search',
    summary: 'Get an official record of the registered owner of a property.',
    description:
      'The Land and Property Registry checks the register and issues an official Land Title Record for a property in the Kingdom of Eelam.',
    active: true,
    order: 50,
    min_reviewer_level: 2,
    validity_days: null,
    max_validity_days: null,
    renewal_allowed: false,
    renewal_validity_days: null,
    review_period_months: null,
    role_key: null,
    document_type: 'land_title_record',
    eligibility: [
      'The property is in the Kingdom of Eelam.',
      'You need the record for a lawful purpose.',
    ],
    conditions: [
      'A Land Title Record shows the register at the date it is issued.',
      'It does not by itself transfer or grant any right to the property.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'property_address', label: 'Address or location of the property', type: 'text', required: true, max_length: 250 },
      { key: 'parcel_number', label: 'Parcel number (if known)', type: 'text', required: false, max_length: 80 },
      { key: 'purpose', label: 'Why do you need the record?', type: 'textarea', required: true, max_length: 1000 },
      declaration,
    ],
  },
  {
    code: 'land_transfer_registration',
    category: 'land',
    name: 'Property Transfer Registration',
    summary: 'Register the transfer of property to a new owner.',
    description:
      'Use this service to record the transfer of land or property in the Kingdom of Eelam. The Land and Property Registry checks the details and issues a Property Registration Certificate to the new owner. A Senior Officer decides.',
    active: true,
    order: 51,
    min_reviewer_level: 3,
    validity_days: null,
    max_validity_days: null,
    renewal_allowed: false,
    renewal_validity_days: null,
    review_period_months: null,
    role_key: null,
    document_type: 'property_registration_certificate',
    eligibility: [
      'You are the seller, the buyer or an authorised representative.',
      'Both parties agree to the transfer.',
      'The property is in the Kingdom of Eelam.',
    ],
    conditions: [
      'The transfer is recorded from the date the officer approves this application.',
      'The Registry may ask for more proof before a decision.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'property_address', label: 'Address or location of the property', type: 'text', required: true, max_length: 250 },
      { key: 'seller_name', label: 'Full name of the current owner (seller)', type: 'text', required: true, max_length: 120 },
      { key: 'buyer_name', label: 'Full name of the new owner (buyer)', type: 'text', required: true, max_length: 120 },
      { key: 'transfer_date', label: 'Date of the transfer', type: 'date', required: true },
      { key: 'supporting_info', label: 'Supporting information', type: 'textarea', required: false, max_length: 2000 },
      declaration,
    ],
  },

  // ------------------------------------------------------------------ Health
  {
    code: 'health_card',
    category: 'health',
    name: 'Health Card',
    summary: 'Register for a Kingdom Health Card for public health services.',
    description:
      'The Ministry of Health issues a Health Card to residents and citizens. Present the card at any public clinic or hospital in the Kingdom of Eelam.',
    active: true,
    order: 60,
    min_reviewer_level: 2,
    validity_days: null,
    max_validity_days: null,
    renewal_allowed: false,
    renewal_validity_days: null,
    review_period_months: null,
    role_key: null,
    document_type: 'health_card',
    eligibility: [
      'You live in the Kingdom of Eelam as a citizen, permanent resident or visa holder.',
      'You have a Minecraft username linked to your account.',
    ],
    conditions: [
      'The card is personal and may only be used by the named holder.',
      'Tell the Ministry of Health if your details change.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'date_of_birth', label: 'Date of birth', type: 'date', required: true },
      { key: 'home_address', label: 'Home address in the Kingdom', type: 'text', required: true, max_length: 250 },
      { key: 'emergency_contact', label: 'Emergency contact (name and Discord username)', type: 'text', required: true, max_length: 200 },
      { key: 'medical_notes', label: 'Important medical information (optional)', type: 'textarea', required: false, max_length: 1000 },
      declaration,
    ],
  },

  // ------------------------------------------------------------------ Education
  {
    code: 'education_school_enrolment',
    category: 'education',
    name: 'School Enrolment',
    summary: 'Enrol a student in a public school in the Kingdom.',
    description:
      'The Ministry of Education places students in public schools. On approval you receive an official School Enrolment Letter for the school and grade level.',
    active: true,
    order: 70,
    min_reviewer_level: 2,
    validity_days: null,
    max_validity_days: null,
    renewal_allowed: false,
    renewal_validity_days: null,
    review_period_months: null,
    role_key: null,
    document_type: 'school_enrolment_letter',
    eligibility: [
      'The student lives in the Kingdom of Eelam.',
      'You are the student, a parent or a legal guardian.',
      'The student is ready for the grade level requested.',
    ],
    conditions: [
      'The enrolment is for the school and grade level shown on the letter.',
      'Tell the school office if your address changes.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'school_name', label: 'Preferred public school', type: 'text', required: true, max_length: 200 },
      {
        key: 'grade_level',
        label: 'Grade level',
        type: 'select',
        required: true,
        options: ['Primary 1', 'Primary 2', 'Primary 3', 'Lower Secondary', 'Upper Secondary'],
      },
      { key: 'guardian_name', label: 'Parent or guardian full name', type: 'text', required: true, max_length: 120 },
      { key: 'home_address', label: 'Home address in the Kingdom', type: 'text', required: true, max_length: 250 },
      declaration,
    ],
  },
  {
    code: 'education_student_card',
    category: 'education',
    name: 'Student Card',
    summary: 'Official student card for students at a recognised institution. Valid for one year.',
    description:
      'A Student Card shows that you are enrolled at a recognised school, college or university in the Kingdom of Eelam. It is valid for one year and can be renewed from your dashboard.',
    active: true,
    order: 71,
    min_reviewer_level: 2,
    validity_days: 365,
    max_validity_days: 365,
    renewal_allowed: true,
    renewal_validity_days: 365,
    review_period_months: null,
    role_key: null,
    document_type: 'student_card',
    eligibility: [
      'You are enrolled at a recognised institution in the Kingdom of Eelam.',
    ],
    conditions: [
      'The card is valid until the expiry date shown on it.',
      'The card is personal and may only be used by the named holder.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'institution_name', label: 'Name of your school, college or university', type: 'text', required: true, max_length: 200 },
      { key: 'course_name', label: 'Course or grade', type: 'text', required: true, max_length: 200 },
      { key: 'study_start_date', label: 'Date your studies started', type: 'date', required: true },
      declaration,
    ],
  },

  // ------------------------------------------------------------------ Transport and Licensing
  {
    code: 'transport_driving_licence',
    category: 'transport',
    name: 'Driving Licence',
    summary: 'Licence to drive on the roads of the Kingdom. Valid for two years.',
    description:
      'The Department of Transport and Licensing issues driving licences to residents and citizens. A licence is valid for two years and can be renewed from your dashboard.',
    active: true,
    order: 80,
    min_reviewer_level: 2,
    validity_days: 730,
    max_validity_days: 1095,
    renewal_allowed: true,
    renewal_validity_days: 730,
    review_period_months: null,
    role_key: null,
    document_type: 'driving_licence',
    eligibility: [
      'You live in the Kingdom of Eelam as a citizen, permanent resident or visa holder.',
      'You have passed the driving test for the class you request, or you hold a valid foreign licence.',
    ],
    conditions: [
      'You may only drive vehicles of the class shown on the licence.',
      'You must follow the road traffic laws of the Kingdom.',
      'The licence is valid until the expiry date shown on it.',
    ],
    questions: [
      ...identityQuestions,
      { key: 'date_of_birth', label: 'Date of birth', type: 'date', required: true },
      {
        key: 'licence_class',
        label: 'Class of vehicle',
        type: 'select',
        required: true,
        options: ['Motorcycle', 'Car', 'Light goods vehicle', 'Heavy goods vehicle', 'Bus'],
      },
      { key: 'home_address', label: 'Home address in the Kingdom', type: 'text', required: true, max_length: 250 },
      { key: 'supporting_info', label: 'Driving test or foreign licence details', type: 'textarea', required: false, max_length: 1500 },
      declaration,
    ],
  },
  {
    code: 'transport_vehicle_registration',
    category: 'transport',
    name: 'Vehicle Registration',
    summary: 'Register a vehicle and receive a Vehicle Registration Certificate.',
    description:
      'The Department of Transport and Licensing keeps the register of vehicles in the Kingdom of Eelam. On approval you receive a Vehicle Registration Certificate for the vehicle.',
    active: true,
    order: 81,
    min_reviewer_level: 2,
    validity_days: null,
    max_validity_days: null,
    renewal_allowed: false,
    renewal_validity_days: null,
    review_period_months: null,
    role_key: null,
    document_type: 'vehicle_registration_certificate',
    eligibility: [
      'You own the vehicle, or you are an authorised representative of the owner.',
      'The vehicle is used in the Kingdom of Eelam.',
    ],
    conditions: [
      'The registration record stays valid while you own the vehicle.',
      'Tell the Department when you sell or transfer the vehicle.',
    ],
    questions: [
      ...identityQuestions,
      {
        key: 'vehicle_type',
        label: 'Type of vehicle',
        type: 'select',
        required: true,
        options: ['Motorcycle', 'Car', 'Light goods vehicle', 'Heavy goods vehicle', 'Bus', 'Boat'],
      },
      { key: 'make_and_model', label: 'Make and model', type: 'text', required: true, max_length: 120 },
      { key: 'year_of_manufacture', label: 'Year of manufacture', type: 'number', required: true },
      { key: 'vehicle_colour', label: 'Main colour', type: 'text', required: true, max_length: 60 },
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
  birth_certificate: 'Birth Certificate',
  marriage_certificate: 'Marriage Certificate',
  name_change_certificate: 'Name Change Certificate',
  business_registration_certificate: 'Business Registration Certificate',
  trade_licence: 'Trade Licence',
  land_title_record: 'Land Title Record',
  property_registration_certificate: 'Property Registration Certificate',
  health_card: 'Kingdom Health Card',
  school_enrolment_letter: 'School Enrolment Letter',
  student_card: 'Student Card',
  driving_licence: 'Driving Licence',
  vehicle_registration_certificate: 'Vehicle Registration Certificate',
};
