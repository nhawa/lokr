import type { DocLike, ExtractedJob, SourcePlatform } from './types.js';
import { normalizeEmploymentType, normalizeSourceUrl, sourcePlatformForUrl } from './url.js';

interface Adapter {
  platform: SourcePlatform;
  matches(host: string, path: string): boolean;
  extract(doc: DocLike, url: string): Partial<ExtractedJob> | null;
}

function text(doc: DocLike, selectors: string): string | null {
  for (const selector of selectors.split(',')) {
    const value = doc.querySelector(selector.trim())?.textContent?.replace(/\s+/g, ' ').trim();
    if (value) return value;
  }
  return null;
}

function makeAdapter(platform: SourcePlatform, selectors: { title: string; company: string; location: string; employment?: string }): Adapter['extract'] {
  return (doc, url) => {
    const title = text(doc, selectors.title);
    const company = text(doc, selectors.company);
    const location = text(doc, selectors.location);
    const employmentRaw = selectors.employment ? text(doc, selectors.employment) : null;
    if (!title || !company || !location) return null;
    return {
      title,
      company,
      location,
      employment_type: normalizeEmploymentType(employmentRaw),
      source_url: normalizeSourceUrl(url),
      source_platform: platform,
    };
  };
}

const ADAPTERS: Adapter[] = [
  {
    platform: 'linkedin',
    matches: (host, path) => host === 'www.linkedin.com' && path.startsWith('/jobs/view/'),
    extract: makeAdapter('linkedin', {
      title: 'h1', company: '.job-details-jc-company-info-container, .job-details-jc-company-name',
      location: '.job-details-jc-location', employment: '.job-details-jc-employment-type',
    }),
  },
  {
    platform: 'jobstreet',
    matches: (host) => host === 'jobstreet.com' || host.endsWith('.jobstreet.com') || host === 'jobstreet.co.id' || host.endsWith('.jobstreet.co.id'),
    extract: makeAdapter('jobstreet', {
      title: 'h1', company: '.job-header--company-name, [data-testid="job-header-company-name"]',
      location: '.job-header--location', employment: '.job-header--job-type',
    }),
  },
  {
    platform: 'indeed',
    matches: (host) => host === 'indeed.com' || host.endsWith('.indeed.com') || host === 'indeed.co.id' || host.endsWith('.indeed.co.id'),
    extract: makeAdapter('indeed', {
      title: 'h2.jobsearch-JobInfoHeader-title, h1', company: '[data-testid="company-name"]',
      location: '.jobsearch-JobInfoHeader--location', employment: '.jobsearch-JobMetadataHeader-item',
    }),
  },
  {
    platform: 'glints',
    matches: (host) => host === 'glints.com' || host.endsWith('.glints.com'),
    extract: makeAdapter('glints', {
      title: 'h1', company: '.job__company-name, .company-name',
      location: '.job__location', employment: '.job__employment-type',
    }),
  },
];

export function extractWithAdapter(doc: DocLike, url: string): { job: Partial<ExtractedJob>; platform: SourcePlatform } | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    for (const adapter of ADAPTERS) {
      if (!adapter.matches(host, parsed.pathname)) continue;
      const job = adapter.extract(doc, url);
      return job ? { job, platform: adapter.platform } : null;
    }
  } catch {
    return null;
  }
  return null;
}
