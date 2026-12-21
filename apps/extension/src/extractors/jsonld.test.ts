import { describe, expect, it } from 'vitest';
import { extractFromJsonLd } from './jsonld.js';
import { el, htmlDoc, scriptJsonLd } from './test-helpers.js';

const url = 'https://www.linkedin.com/jobs/view/12?utm_source=test#top';
const posting = { '@type': 'JobPosting', title: 'Engineer', hiringOrganization: { name: 'Acme' }, jobLocation: { address: { addressLocality: 'London', addressRegion: 'Greater London', addressCountry: 'UK' } }, employmentType: ['FULL_TIME', 'CONTRACT'], jobLocationType: 'TELECOMMUTE', baseSalary: { currency: 'GBP', value: { minValue: 50, maxValue: 80, unitText: 'HOUR' } }, description: '<p>Build <b>systems</b></p>', datePosted: '2026-12-12' };

describe('extractFromJsonLd', () => {
  it('maps a JobPosting and normalizes its values', () => {
    const result = extractFromJsonLd(htmlDoc([scriptJsonLd(posting)]), url);
    expect(result).toMatchObject({ title: 'Engineer', company: 'Acme', location: 'London, Greater London, UK', employment_type: 'full_time', workplace_type: 'remote', salary: '50–80 HOUR GBP', description: 'Build systems', posted_at: '2026-12-12', source_url: 'https://www.linkedin.com/jobs/view/12', source_platform: 'linkedin' });
  });

  it('finds postings in @graph, arrays, and later scripts', () => {
    expect(extractFromJsonLd(htmlDoc([scriptJsonLd({ '@graph': [{ '@type': 'Organization' }, posting] })]), url)?.title).toBe('Engineer');
    expect(extractFromJsonLd(htmlDoc([scriptJsonLd([{ '@type': 'Organization' }, posting])]), url)?.title).toBe('Engineer');
    expect(extractFromJsonLd(htmlDoc([scriptJsonLd('{invalid'), scriptJsonLd(posting)]), url)?.title).toBe('Engineer');
  });

  it('supports type arrays and ignores malformed, non-posting, and title-less data', () => {
    const arrayType = { '@type': ['Thing', 'JOBPOSTING'], title: 'Designer' };
    expect(extractFromJsonLd(htmlDoc([scriptJsonLd({ '@type': 'Organization', name: 'Acme' }), scriptJsonLd(arrayType)]), url)?.title).toBe('Designer');
    expect(extractFromJsonLd(htmlDoc([el('script', { type: 'application/ld+json' }, '{broken')]), url)).toBeNull();
    expect(extractFromJsonLd(htmlDoc([scriptJsonLd({ '@type': 'Organization', title: 'No job' })]), url)).toBeNull();
    expect(extractFromJsonLd(htmlDoc([scriptJsonLd({ '@type': 'JobPosting' })]), url)).toBeNull();
  });

  it('drops invalid posted dates', () => {
    const result = extractFromJsonLd(htmlDoc([scriptJsonLd({ ...posting, datePosted: 'not a date' })]), url);
    expect(result?.posted_at).toBeNull();
  });
});
