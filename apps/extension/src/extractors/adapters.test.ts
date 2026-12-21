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

  it('extracts the live LinkedIn prose shape: About + Roles and Responsibilities + Requirements', () => {
    // Mirrors the captured search-results page (job 4504547566): prose
    // under "About Amartha", <ul> under "Roles and Responsibilities:"
    // and "Requirements", no "Job Description" heading. The old parser
    // returned null description and the generic extractor grabbed the
    // whole search-results page instead.
    const doc = htmlDoc([
      el('div', { 'data-sdui-screen': 'com.linkedin.sdui.flagshipnav.jobs.SemanticJobDetails' }, '', [
        el('a', { href: 'https://www.linkedin.com/company/amartha/', 'aria-label': 'Company, Amartha Financial.' }, 'Amartha Financial'),
        el('a', { href: 'https://www.linkedin.com/jobs/view/4504547566/?trackingId=abc' }, 'Senior Backend Engineer'),
        el('p', {}, '', [
          el('span', {}, 'Jakarta Metropolitan Area, Indonesia'),
          el('span', {}, '·'),
          el('span', {}, 'Under 10 applicants'),
        ]),
        el('span', {}, 'On-site'),
        el('span', {}, 'Full-time'),
        el('div', { 'data-testid': 'expandable-text-box' }, '', [
          el('strong', {}, 'About Amartha'),
          el('span', {}, 'At Amartha, we empower micro-businesses across Indonesia.'),
          el('strong', {}, 'Roles and Responsibilities:'),
          el('ul', {}, '', [
            el('li', {}, 'Lead the design of scalable backend services using Go.'),
            el('li', {}, 'Own the end-to-end lifecycle of critical backend services.'),
          ]),
          el('strong', {}, 'Requirements'),
          el('ul', {}, '', [
            el('li', {}, '5+ years of backend engineering experience with Go.'),
            el('li', {}, 'Deep understanding of distributed systems.'),
          ]),
        ]),
      ]),
    ]);
    const result = extractWithAdapter(doc, 'https://www.linkedin.com/jobs/search-results/?currentJobId=4504547566');
    expect(result?.job).toMatchObject({
      title: 'Senior Backend Engineer',
      company: 'Amartha Financial',
      location: 'Jakarta Metropolitan Area, Indonesia',
      responsibilities: ['Lead the design of scalable backend services using Go.', 'Own the end-to-end lifecycle of critical backend services.'],
      requirements: ['5+ years of backend engineering experience with Go.', 'Deep understanding of distributed systems.'],
      description: expect.stringContaining('At Amartha, we empower micro-businesses'),
    });
    expect(result?.job?.description).not.toContain('Jobs that match your profile');
    expect(result?.job?.source_url).toContain('/jobs/view/4504547566/');
  });

  it('extracts Benefits from the expandable-text-box', () => {
    const doc = htmlDoc([
      el('div', { 'data-sdui-screen': 'com.linkedin.sdui.flagshipnav.jobs.SemanticJobDetails' }, '', [
        el('a', { href: 'https://www.linkedin.com/company/acme/', 'aria-label': 'Company, Acme.' }, 'Acme'),
        el('a', { href: 'https://www.linkedin.com/jobs/view/1' }, 'Engineer'),
        el('p', {}, '', [el('span', {}, 'Jakarta, Indonesia'), el('span', {}, '·'), el('span', {}, '1 hour ago')]),
        el('span', {}, 'Remote'),
        el('span', {}, 'Full-time'),
        el('div', { 'data-testid': 'expandable-text-box' }, '', [
          el('strong', {}, 'Benefits'),
          el('ul', {}, '', [
            el('li', {}, 'No fixed budget, we hire globally'),
            el('li', {}, 'Primarily remote, with offices in London and Hong Kong'),
          ]),
        ]),
      ]),
    ]);
    expect(extractWithAdapter(doc, 'https://www.linkedin.com/jobs/search-results/?currentJobId=1')?.job.benefits).toEqual([
      'No fixed budget, we hire globally',
      'Primarily remote, with offices in London and Hong Kong',
    ]);
  });

  it('extracts Benefits found in job post below the pane when the box has none', () => {
    const doc = htmlDoc([
      el('div', { 'data-sdui-screen': 'com.linkedin.sdui.flagshipnav.jobs.SemanticJobDetails' }, '', [
        el('a', { href: 'https://www.linkedin.com/company/acme/', 'aria-label': 'Company, Acme.' }, 'Acme'),
        el('a', { href: 'https://www.linkedin.com/jobs/view/1' }, 'Engineer'),
        el('p', {}, '', [el('span', {}, 'Jakarta, Indonesia'), el('span', {}, '·'), el('span', {}, '1 hour ago')]),
        el('span', {}, 'Remote'),
        el('span', {}, 'Full-time'),
        el('div', { 'data-testid': 'expandable-text-box' }, '', [
          el('strong', {}, 'Responsibilities'),
          el('ul', {}, '', [el('li', {}, 'Build products.')]),
        ]),
        el('h2', {}, 'Benefits found in job post'),
        el('span', {}, 'Medical insurance'),
        el('span', {}, 'Paid time off'),
        el('h2', {}, 'About the company'),
        el('span', {}, 'Acme builds software.'),
      ]),
    ]);
    expect(extractWithAdapter(doc, 'https://www.linkedin.com/jobs/view/1')?.job.benefits).toEqual(['Medical insurance', 'Paid time off']);
  });

  it('extracts What You\'ll Do and Requirements from ordered lists', () => {
    // Some posts use <ol> instead of <ul> under the same headings.
    const doc = htmlDoc([
      el('div', { 'data-sdui-screen': 'com.linkedin.sdui.flagshipnav.jobs.SemanticJobDetails' }, '', [
        el('a', { href: 'https://www.linkedin.com/company/first-circle/', 'aria-label': 'Company, First Circle.' }, 'First Circle'),
        el('a', { href: 'https://www.linkedin.com/jobs/view/1' }, 'Backend Engineer'),
        el('p', {}, '', [el('span', {}, 'Singapore, Singapore, Singapore'), el('span', {}, '·'), el('span', {}, '2 days ago')]),
        el('span', {}, 'Remote'),
        el('span', {}, 'Full-time'),
        el('div', { 'data-testid': 'expandable-text-box' }, '', [
          el('strong', {}, 'What You\'ll Do'),
          el('ol', {}, '', [
            el('li', {}, 'Build and evolve backend services and APIs.'),
            el('li', {}, 'Take features from first idea to production.'),
          ]),
          el('strong', {}, 'Requirements'),
          el('ol', {}, '', [
            el('li', {}, '5+ years of experience building backend systems in Kotlin, Java, or Ruby.'),
            el('li', {}, 'Strong foundations in API design and relational databases.'),
          ]),
        ]),
      ]),
    ]);
    const result = extractWithAdapter(doc, 'https://www.linkedin.com/jobs/view/1');
    expect(result?.job.responsibilities).toEqual([
      'Build and evolve backend services and APIs.',
      'Take features from first idea to production.',
    ]);
    expect(result?.job.requirements).toEqual([
      '5+ years of experience building backend systems in Kotlin, Java, or Ruby.',
      'Strong foundations in API design and relational databases.',
    ]);
  });
});
