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

  it('extracts the LinkedIn SDUI detail pane on search-results', () => {
    // Mirrors the live SDUI markup: SemanticJobDetails pane, title link,
    // company aria-label, header line, expandable-text-box sections.
    const doc = htmlDoc([
      el('div', { 'data-sdui-screen': 'com.linkedin.sdui.flagshipnav.jobs.SemanticJobDetails' }, '', [
        el('a', { href: 'https://www.linkedin.com/company/cermati/life/', 'aria-label': 'Company, Cermati Fintech Group.' }, 'Cermati Fintech Group'),
        el('a', { href: 'https://www.linkedin.com/jobs/view/4459666637/?trackingId=xzGLpinsQJr7adaHPCoo0g%3D%3D&refId=2NXaE5szXPtcoA%2BLN4SwjA%3D%3D' }, 'Senior Software Engineer'),
        el('p', {}, '', [
          el('span', {}, 'Jakarta, Jakarta, Indonesia'),
          el('span', {}, '·'),
          el('span', {}, 'Reposted 1 month ago'),
          el('span', {}, '·'),
          el('span', {}, 'Over 100 applicants'),
        ]),
        el('span', {}, 'On-site'),
        el('span', {}, 'Full-time'),
        el('div', { 'data-testid': 'expandable-text-box' }, '', [
          el('strong', {}, 'Job Description'),
          el('ul', {}, '', [
            el('li', {}, 'Deep understanding of designing and building scalable, reliable systems in Indonesia, Jakarta.'),
            el('li', {}, 'Build reliable products.'),
            el('li', {}, 'Work with Kubernetes.'),
          ]),
          el('strong', {}, 'Qualifications'),
          el('ul', {}, '', [el('li', {}, '4+ years experience.')]),
        ]),
      ]),
    ]);
    const result = extractWithAdapter(doc, 'https://www.linkedin.com/jobs/search-results/?currentJobId=4459666637');
    expect(result?.platform).toBe('linkedin');
    expect(result?.job).toMatchObject({
      title: 'Senior Software Engineer',
      company: 'Cermati Fintech Group',
      location: 'Jakarta, Jakarta, Indonesia',
      workplace_type: 'on_site',
      employment_type: 'full_time',
      description: 'Deep understanding of designing and building scalable, reliable systems in Indonesia, Jakarta.\nBuild reliable products.\nWork with Kubernetes.',
      responsibilities: ['Deep understanding of designing and building scalable, reliable systems in Indonesia, Jakarta.', 'Build reliable products.', 'Work with Kubernetes.'],
      qualifications: ['4+ years experience.'],
      source_platform: 'linkedin',
    });
    expect(result?.job.source_url).toContain('/jobs/view/4459666637/');
    expect(result?.job.source_url).toContain('trackingId=xzGLpinsQJr7adaHPCoo0g%3D%3D');
  });

  it('falls back to legacy LinkedIn selectors on /jobs/view', () => {
    const doc = htmlDoc([
      el('h1', {}, 'Engineer'),
      el('div', { class: 'job-details-jc-company-info-container' }, 'Acme'),
      el('div', { class: 'job-details-jc-location' }, 'London'),
    ]);
    expect(extractWithAdapter(doc, 'https://www.linkedin.com/jobs/view/1')?.job.title).toBe('Engineer');
  });

  it('extracts the LinkedIn JobDetails pane on /jobs/view', () => {
    // /jobs/view variant: title is a <p>, the /jobs/view anchor is empty,
    // company still carries the aria-label.
    const doc = htmlDoc([
      el('div', { 'data-sdui-screen': 'com.linkedin.sdui.flagshipnav.jobs.JobDetails' }, '', [
        el('a', { href: 'https://www.linkedin.com/company/cermati/life/', 'aria-label': 'Company, Cermati Fintech Group.' }, 'Cermati Fintech Group'),
        el('p', {}, 'Cermati Fintech Group'),
        el('p', {}, 'Senior Software Engineer'),
        el('a', { href: 'https://www.linkedin.com/jobs/view/4459666637/?alternativeChannel=search' }, ''),
        el('p', {}, '', [
          el('span', {}, 'Jakarta, Jakarta, Indonesia'),
          el('span', {}, '·'),
          el('span', {}, 'Reposted 1 month ago'),
          el('span', {}, '·'),
          el('span', {}, 'Over 100 applicants'),
        ]),
        el('span', {}, 'On-site'),
        el('span', {}, 'Full-time'),
        el('div', { 'data-testid': 'expandable-text-box' }, '', [
          el('strong', {}, 'Job Description'),
          el('ul', {}, '', [el('li', {}, 'Build reliable products.')]),
          el('strong', {}, 'Qualifications'),
          el('ul', {}, '', [el('li', {}, '4+ years experience.')]),
        ]),
      ]),
    ]);
    const result = extractWithAdapter(doc, 'https://www.linkedin.com/jobs/view/4459666637/?alternativeChannel=search');
    expect(result?.platform).toBe('linkedin');
    expect(result?.job).toMatchObject({
      title: 'Senior Software Engineer',
      company: 'Cermati Fintech Group',
      location: 'Jakarta, Jakarta, Indonesia',
      workplace_type: 'on_site',
      employment_type: 'full_time',
      description: 'Build reliable products.',
      responsibilities: ['Build reliable products.'],
      qualifications: ['4+ years experience.'],
    });
  });
});
