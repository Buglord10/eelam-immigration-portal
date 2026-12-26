// Public content for the Government of the Kingdom of Eelam portal.
// Departments, news, laws and offices are served read-only at /api/public/content.
// Online applications for each department use the same account and application system.

export interface Department {
  slug: string;
  name: string;
  lead: string;
  description: string;
  responsibilities: string[];
  /** Service categories shown by this body (matches the categories in the service catalogue). */
  categories: string[];
  email: string;
  address: string;
  hours: string;
}

export interface NewsItem {
  slug: string;
  title: string;
  date: string;
  department: string;
  summary: string;
  body: string[];
}

export interface LawItem {
  chapter: string;
  title: string;
  year: number;
  summary: string;
}

export interface Office {
  name: string;
  department: string;
  address: string;
  hours: string;
  email: string;
}

export const DEPARTMENTS: Department[] = [
  {
    slug: 'immigration',
    name: 'Immigration and Citizenship Authority',
    lead: 'Director of Immigration',
    description:
      'Decides who may visit, work, live and belong in the Kingdom. Keeps the National Immigration Register and issues citizenship, visa, work permit and residency documents.',
    responsibilities: ['Citizenship', 'Visas and work permits', 'Permanent residency', 'National Immigration Register'],
    categories: ['citizenship', 'visa', 'residency'],
    email: 'immigration@kingdom-of-eelam.example',
    address: 'Immigration Office, Royal Capital',
    hours: 'Monday to Friday, 09:00–17:00',
  },
  {
    slug: 'civil-registry',
    name: 'Civil Registry Office',
    lead: 'Registrar General',
    description:
      'Records births, marriages, name changes and deaths in the Kingdom. Issues certificates that prove civil status for life events.',
    responsibilities: ['Birth registration', 'Marriage registration', 'Name changes', 'Civil records'],
    categories: ['civil'],
    email: 'civil@kingdom-of-eelam.example',
    address: 'Civil Registry House, Royal Capital',
    hours: 'Monday to Friday, 08:30–16:30',
  },
  {
    slug: 'trade',
    name: 'Ministry of Trade and Industry',
    lead: 'Minister of Trade and Industry',
    description:
      'Supports business, trade and industry in the Kingdom. Keeps the register of businesses and issues trade licences.',
    responsibilities: ['Business registration', 'Trade licences', 'Consumer protection', 'Fair trade'],
    categories: ['business'],
    email: 'trade@kingdom-of-eelam.example',
    address: 'Trade House, Port Eelam',
    hours: 'Monday to Friday, 09:00–17:00',
  },
  {
    slug: 'land',
    name: 'Land and Property Registry',
    lead: 'Registrar of Lands',
    description:
      'Keeps the public register of land and property in the Kingdom. Provides official title records and records property transfers.',
    responsibilities: ['Land title records', 'Property transfers', 'Boundary records', 'Public land register'],
    categories: ['land'],
    email: 'lands@kingdom-of-eelam.example',
    address: 'Registry Building, Royal Capital',
    hours: 'Monday to Friday, 09:00–16:00',
  },
  {
    slug: 'health',
    name: 'Ministry of Health',
    lead: 'Minister of Health',
    description:
      'Runs the public health services of the Kingdom. Issues Health Cards for use at public clinics and hospitals.',
    responsibilities: ['Public clinics and hospitals', 'Health cards', 'Disease prevention', 'Public health advice'],
    categories: ['health'],
    email: 'health@kingdom-of-eelam.example',
    address: 'Ministry of Health, Royal Capital',
    hours: 'Monday to Friday, 08:30–16:30',
  },
  {
    slug: 'education',
    name: 'Ministry of Education',
    lead: 'Minister of Education',
    description:
      'Runs public schools in the Kingdom and recognises colleges and universities. Handles school enrolment and student cards.',
    responsibilities: ['Public schools', 'School enrolment', 'Student cards', 'National curriculum'],
    categories: ['education'],
    email: 'education@kingdom-of-eelam.example',
    address: 'Education House, Royal Capital',
    hours: 'Monday to Friday, 08:30–16:30',
  },
  {
    slug: 'transport',
    name: 'Department of Transport and Licensing',
    lead: 'Commissioner of Transport',
    description:
      'Keeps roads and public transport safe. Issues driving licences and keeps the register of vehicles.',
    responsibilities: ['Driving licences', 'Vehicle registration', 'Road safety', 'Public transport'],
    categories: ['transport'],
    email: 'transport@kingdom-of-eelam.example',
    address: 'Transport Offices, Port Eelam',
    hours: 'Monday to Friday, 09:00–17:00',
  },
];

export const NEWS: NewsItem[] = [
  {
    slug: 'all-public-services-on-one-portal',
    title: 'All public services now use one Government portal',
    date: '2026-12-22',
    department: 'Office of the Prime Minister',
    summary:
      'Citizens and residents can now apply for civil registry, business, land, health, education and transport services with the same account they use for immigration.',
    body: [
      'The Government of the Kingdom of Eelam has moved every online public service to one portal. People sign in once and use the same account, profile and notification list for all departments.',
      'New online services include Birth, Marriage and Name Change certificates from the Civil Registry Office, Business Registration and Trade Licences from the Ministry of Trade and Industry, Land Title Searches and Property Transfer Registration, Health Cards, School Enrolment, Student Cards, Driving Licences and Vehicle Registration.',
      'Every approved application now produces an official document with a QR code. Anyone can check a document on the public verification page.',
      '“One account, one record and one place to follow every application,” said the Prime Minister. “The Government serves the people, not separate offices.”',
    ],
  },
  {
    slug: 'driving-licences-online',
    title: 'Driving licences and vehicle registration now available online',
    date: '2026-12-18',
    department: 'Department of Transport and Licensing',
    summary: 'Drivers can apply for a two-year licence and register a vehicle from their dashboard.',
    body: [
      'The Department of Transport and Licensing now accepts Driving Licence and Vehicle Registration applications on the Government portal.',
      'A Driving Licence is valid for two years. Licence holders can renew it from the approved application in their dashboard before it expires.',
      'Applicants should keep the details of their driving test or foreign licence ready. Officers may ask for more information before a decision.',
    ],
  },
  {
    slug: 'civil-registry-hours-extended',
    title: 'Civil Registry Office extends opening hours in the Royal Capital',
    date: '2026-12-12',
    department: 'Civil Registry Office',
    summary: 'The Royal Capital office is now open until 16:30 every weekday for in-person help with online applications.',
    body: [
      'The Civil Registry Office at Civil Registry House in the Royal Capital now opens from 08:30 to 16:30, Monday to Friday.',
      'Staff can help residents create an account, complete a Birth Certificate or Marriage Certificate application, and understand what documents they need.',
      'Most applications can be completed online at any time without a visit to the office.',
    ],
  },
  {
    slug: 'trade-licence-renewals-online',
    title: 'Trade Licence renewals are now online',
    date: '2026-12-05',
    department: 'Ministry of Trade and Industry',
    summary: 'Businesses can renew a one-year Trade Licence from the approved application in their dashboard.',
    body: [
      'Registered businesses can now renew a Trade Licence online. Open your approved Trade Licence application in your dashboard and choose the renewal option.',
      'A Trade Licence is valid for one year. The Ministry reminds businesses to renew before the expiry date shown on the licence.',
      'Business Registration, which records a new business in the Kingdom, is also available online.',
    ],
  },
  {
    slug: 'health-cards-online',
    title: 'Health Card applications move online',
    date: '2026-11-27',
    department: 'Ministry of Health',
    summary: 'Residents can apply for a Kingdom Health Card on the portal and present the official card at public clinics and hospitals.',
    body: [
      'The Ministry of Health now accepts Health Card applications on the Government portal. The card is issued after an officer checks the details.',
      'A Health Card is personal to the named holder. Tell the Ministry of Health if your address or emergency contact changes.',
      'Patients should still go to the nearest clinic or hospital in an emergency. The Health Card is not needed for emergency care.',
    ],
  },
  {
    slug: 'digital-government-act-comes-into-force',
    title: 'Digital Government Act comes into force',
    date: '2026-11-15',
    department: 'Office of the Prime Minister',
    summary: 'The new law sets common rules for online public services, records, privacy and audit across every department.',
    body: [
      'The Digital Government Act came into force today. It requires every public body to offer its services through the Government portal and to keep a clear record of every decision.',
      'The Act also protects personal data. Departments may only ask for the information they need to decide an application, and officers may only open the applications assigned to their duties.',
      'Citizens can read the Act and other laws in the Laws section of the portal.',
    ],
  },
];

export const LAWS: LawItem[] = [
  {
    chapter: '1',
    title: 'Constitution of the Kingdom of Eelam',
    year: 2026,
    summary: 'The supreme law of the Kingdom. Sets out the Crown, the rights of citizens and residents, and the duties of public bodies.',
  },
  {
    chapter: '12',
    title: 'Immigration and Citizenship Act',
    year: 2026,
    summary: 'Rules for citizenship, visas, work permits and permanent residency, and the National Immigration Register.',
  },
  {
    chapter: '18',
    title: 'Civil Registration Act',
    year: 2026,
    summary: 'Requires the Civil Registry Office to record births, marriages and name changes and to issue certificates.',
  },
  {
    chapter: '24',
    title: 'Business Registration and Trade Act',
    year: 2026,
    summary: 'Rules for registering businesses in the Kingdom and for holding an annual Trade Licence.',
  },
  {
    chapter: '31',
    title: 'Land and Property Act',
    year: 2026,
    summary: 'Establishes the public land register, title records and the rules for recording property transfers.',
  },
  {
    chapter: '37',
    title: 'Public Health Act',
    year: 2026,
    summary: 'Sets up the public health services of the Kingdom and provides for the Kingdom Health Card.',
  },
  {
    chapter: '42',
    title: 'Education Act',
    year: 2026,
    summary: 'Covers public schools, school enrolment, recognised institutions and student cards.',
  },
  {
    chapter: '48',
    title: 'Road Traffic and Licensing Act',
    year: 2026,
    summary: 'Rules for driving licences, vehicle registration and road safety in the Kingdom.',
  },
  {
    chapter: '55',
    title: 'Digital Government Act',
    year: 2026,
    summary: 'Common rules for online public services, personal data, records and audit across all departments.',
  },
];

export const OFFICES: Office[] = [
  {
    name: 'Immigration Office',
    department: 'Immigration and Citizenship Authority',
    address: 'Immigration Office, Royal Capital',
    hours: 'Monday to Friday, 09:00–17:00',
    email: 'immigration@kingdom-of-eelam.example',
  },
  {
    name: 'Civil Registry House',
    department: 'Civil Registry Office',
    address: 'Civil Registry House, Royal Capital',
    hours: 'Monday to Friday, 08:30–16:30',
    email: 'civil@kingdom-of-eelam.example',
  },
  {
    name: 'Trade House',
    department: 'Ministry of Trade and Industry',
    address: 'Trade House, Port Eelam',
    hours: 'Monday to Friday, 09:00–17:00',
    email: 'trade@kingdom-of-eelam.example',
  },
  {
    name: 'Land and Property Registry',
    department: 'Land and Property Registry',
    address: 'Registry Building, Royal Capital',
    hours: 'Monday to Friday, 09:00–16:00',
    email: 'lands@kingdom-of-eelam.example',
  },
  {
    name: 'Transport Offices',
    department: 'Department of Transport and Licensing',
    address: 'Transport Offices, Port Eelam',
    hours: 'Monday to Friday, 09:00–17:00',
    email: 'transport@kingdom-of-eelam.example',
  },
];

export function publicContent() {
  return {
    government: {
      name: 'Government of the Kingdom of Eelam',
      motto: 'One account for every public service.',
    },
    departments: DEPARTMENTS,
    news: NEWS,
    laws: LAWS,
    offices: OFFICES,
  };
}
