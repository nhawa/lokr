import { describe, expect, it } from 'vitest';
import { extractWithAdapter } from './adapters.js';
import { el, htmlDoc } from './test-helpers.js';

const fixtures = [
  ['https://www.linkedin.com/jobs/view/1', [el('h1', {}, 'Engineer'), el('div', { class: 'job-details-jc-company-info-container' }, 'Acme'), el('div', { class: 'job-details-jc-location' }, 'London')], 'linkedin'],
  ['https://au.jobstreet.com/job/1', [el('h1', {}, 'Designer'), el('div', { class: 'job-header--company-name' }, 'Studio'), el('div', { class: 'job-header--location' }, 'Sydney')], 'jobstreet'],
  ['https://www.indeed.com/viewjob?jk=1', [el('h2', { class: 'jobsearch-JobInfoHeader-title' }, 'Analyst'), el('div', { 'data-testid': 'company-name' }, 'North'), el('div', { class: 'jobsearch-JobInfoHeader--location' }, 'Boston')], 'indeed'],
  ['https://glints.com/id/opportunities/jobs/1', [el('h1', {}, 'Product Manager'), el('div', { class: 'job__company-name' }, 'Glints Co'), el('div', { class: 'job__location' }, 'Jakarta')], 'glints'],
] as const;

describe('platform adapters', () => {
  it.each(fixtures)('extracts the synthetic %s fixture', (url, elements, platform) => {
    const result = extractWithAdapter(htmlDoc([...elements]), url);
    expect(result?.platform).toBe(platform);
    expect(result?.job.title).toBeTruthy();
    expect(result?.job.company).toBeTruthy();
    expect(result?.job.location).toBeTruthy();
  });

  it('returns null when selectors are missing or the URL is unmatched', () => {
    expect(extractWithAdapter(htmlDoc([el('h1', {}, 'Missing selectors')]), fixtures[0][0])).toBeNull();
    expect(extractWithAdapter(htmlDoc([el('h1', {}, 'Other')]), 'https://example.org/jobs/1')).toBeNull();
    expect(extractWithAdapter(htmlDoc([el('h1', {}, 'Not a job')]), 'https://www.linkedin.com/jobs/search/')).toBeNull();
  });
});
