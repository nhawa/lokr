import type { DocElement, DocLike, ExtractedJob, SourcePlatform } from './types.js';
import { normalizeEmploymentType, normalizeSourceUrl, normalizeWorkplaceType } from './url.js';

// LinkedIn's SDUI detail pane (search-results and /jobs/view/ render the same
// component). The pane is marked by data-sdui-screen; its header carries the
// title link, company link, location line, posted/employment/workplace
// chips, and the description lives in [data-testid="expandable-text-box"]
// as <strong> sections followed by <ul> item lists.

function cleanText(value: string | null | undefined): string | null {
  const cleaned = (value ?? '').replace(/\s+/g, ' ').trim();
  return cleaned || null;
}


function allDescendants(el: DocElement): DocElement[] {
  const out: DocElement[] = [];
  for (const child of Array.from(el.children)) {
    out.push(child, ...allDescendants(child));
  }
  return out;
}

function extractLinkedInSdui(doc: DocLike, url: string): Partial<ExtractedJob> | null {
  // The detail pane renders as either SemanticJobDetails (search-results)
  // or JobDetails (/jobs/view). Both share the same header and
  // expandable-text-box body.
  const pane = doc.querySelector('[data-sdui-screen="com.linkedin.sdui.flagshipnav.jobs.SemanticJobDetails"]')
    ?? doc.querySelector('[data-sdui-screen="com.linkedin.sdui.flagshipnav.jobs.JobDetails"]');
  if (!pane) return null;

  const descendants = allDescendants(pane);
  const companyEl = descendants.find((el) => el.tagName.toUpperCase() === 'A' && (el.getAttribute('aria-label') ?? '').startsWith('Company,'));
  const company = cleanText(companyEl?.getAttribute('aria-label')?.replace(/^Company,\s*/, '').replace(/\.$/, ''));
  // Title: the first non-empty anchor pointing at /jobs/view/<id> (the
  // company anchor points at /company/... and is skipped). In the
  // JobDetails variant the title is a <p> and the anchor is empty, so
  // fall back to the first <p> that is not the company name.
  // Canonical job URL: the /jobs/view anchor in the header carries the
  // tracking/ref query the tab URL lacks. Fall back to the tab URL.
  const titleAnchor = descendants.find((el) => el.tagName.toUpperCase() === 'A' && (el.getAttribute('href') ?? '').includes('/jobs/view/'));
  const canonicalUrl = titleAnchor?.getAttribute('href')?.startsWith('http') ? titleAnchor.getAttribute('href') : null;
  const titleEl = descendants.find((el) => el.tagName.toUpperCase() === 'A' && (el.getAttribute('href') ?? '').includes('/jobs/view/') && cleanText(el.textContent))
    ?? descendants.find((el) => el.tagName.toUpperCase() === 'P' && cleanText(el.textContent) && cleanText(el.textContent) !== company);
  const title = cleanText(titleEl?.textContent);
  if (!title) return null;

  // Location is the first <span> inside the header <p> that also contains
  // the "·" separators (posted, applicants). Leaf <li> items in the
  // expandable box can look like "City, State, Country" too, so never
  // scan the whole pane for a comma pattern.
  const headerLine = descendants.find((el) => el.tagName.toUpperCase() === 'P' && (el.textContent ?? '').includes('·'));
  const location = headerLine
    ? cleanText(allDescendants(headerLine).find((el) => el.tagName.toUpperCase() === 'SPAN' && cleanText(el.textContent))?.textContent)
    : null;
  // Workplace/employment chips are short leaf nodes near the header, not
  // inside the header <p>; scan only short leaf texts so long <li>
  // items in the expandable box cannot match.
  const shortLeaves = descendants
    .filter((el) => el.children.length === 0 && (cleanText(el.textContent)?.length ?? 0) <= 20)
    .map((el) => cleanText(el.textContent) as string);
  const headerText = shortLeaves.join(' ');
  const workplace = /\bremote\b/i.test(headerText) ? 'remote'
    : /\bhybrid\b/i.test(headerText) ? 'hybrid'
    : /\bon[- ]site\b/i.test(headerText) ? 'on_site' : null;
  const employmentRaw = shortLeaves.find((text) => /^(full[- ]time|part[- ]time|contract|internship)$/i.test(text)) ?? null;

  // Expandable box: <strong> headings with a following sibling <ul>.
  // Walk the box's children in document order and attach each <ul> to the
  // most recent <strong>.
  const box = doc.querySelector('[data-testid="expandable-text-box"]');
  let description: string | null = null;
  let responsibilities: string[] | null = null;
  let qualifications: string[] | null = null;
  if (box) {
    let current: string | null = null;
    for (const el of allDescendants(box)) {
      if (el.tagName.toUpperCase() === 'STRONG') {
        current = cleanText(el.textContent)?.toLowerCase() ?? null;
      } else if (el.tagName.toUpperCase() === 'UL' && current) {
        const items = allDescendants(el).filter((item) => item.tagName.toUpperCase() === 'LI').map((item) => cleanText(item.textContent)).filter((value): value is string => !!value);
        if (/description/.test(current)) {
          if (!description) description = items.join('\n');
          if (!responsibilities) responsibilities = items;
        } else if (/qualification/.test(current)) {
          if (!qualifications) qualifications = items;
        }
      }
    }
  }

  return {
    title,
    company,
    location,
    employment_type: normalizeEmploymentType(employmentRaw),
    workplace_type: workplace ? normalizeWorkplaceType(workplace) : null,
    description,
    responsibilities,
    qualifications,
    source_url: normalizeSourceUrl(canonicalUrl ?? url),
    source_platform: 'linkedin',
  };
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

function extractLinkedInLegacy(doc: DocLike, url: string): Partial<ExtractedJob> | null {
  return makeAdapter('linkedin', {
    title: 'h1', company: '.job-details-jc-company-info-container, .job-details-jc-company-name',
    location: '.job-details-jc-location', employment: '.job-details-jc-employment-type',
  })(doc, url);
}
interface Adapter {
  platform: SourcePlatform;
  matches(host: string, path: string): boolean;
  extract(doc: DocLike, url: string): Partial<ExtractedJob> | null;
}


const ADAPTERS: Adapter[] = [
  {
    platform: 'linkedin',
    // SDUI detail pane appears on /jobs/search-results and /jobs/view;
    // the legacy DOM only on /jobs/view.
    matches: (host, path) => host === 'www.linkedin.com' && path.startsWith('/jobs/'),
    extract: (doc, url) => extractLinkedInSdui(doc, url) ?? extractLinkedInLegacy(doc, url),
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
