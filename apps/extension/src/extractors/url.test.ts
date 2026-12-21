import { describe, expect, it } from 'vitest';
import { normalizeEmploymentType, normalizeSourceUrl, normalizeWorkplaceType, sourcePlatformForUrl } from './url.js';

describe('URL helpers', () => {
  it('removes fragments and tracking parameters but keeps other query data', () => {
    expect(normalizeSourceUrl('https://www.linkedin.com/jobs/view/7?keep=x&utm_source=a&refId=b#details')).toBe('https://www.linkedin.com/jobs/view/7?keep=x');
    expect(normalizeSourceUrl('not a url#x')).toBe('not a url#x');
  });

  it.each([
    ['https://www.linkedin.com/jobs/view/1', 'linkedin'],
    ['https://au.jobstreet.com/job/1', 'jobstreet'],
    ['https://id.jobstreet.co.id/job/1', 'jobstreet'],
    ['https://id.indeed.co.id/viewjob', 'indeed'],
    ['https://glints.com/id/opportunities/jobs/1', 'glints'],
    ['https://example.org/jobs/1', 'other'],
  ])('recognizes %s', (url, expected) => expect(sourcePlatformForUrl(url)).toBe(expected));

  it('normalizes employment and workplace values', () => {
    expect(normalizeEmploymentType('FULL_TIME')).toBe('full_time');
    expect(normalizeEmploymentType('part-time')).toBe('part_time');
    expect(normalizeEmploymentType('something new')).toBe('other');
    expect(normalizeEmploymentType(' ')).toBeNull();
    expect(normalizeWorkplaceType('TELECOMMUTE')).toBe('remote');
    expect(normalizeWorkplaceType('on-site')).toBe('on_site');
    expect(normalizeWorkplaceType('office-ish')).toBeNull();
  });
});
