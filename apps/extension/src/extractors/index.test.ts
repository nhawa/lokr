import { describe, expect, it } from 'vitest';
import { extractJob } from './index.js';
import { el, htmlDoc, scriptJsonLd } from './test-helpers.js';

const url = 'https://www.linkedin.com/jobs/view/77';
const adapterDom = () => htmlDoc([
  el('h1', {}, 'DOM title'),
  el('div', { class: 'job-details-jc-company-info-container' }, 'DOM company'),
  el('div', { class: 'job-details-jc-location' }, 'DOM location'),
  el('main', {}, 'A detailed remote full-time role.'),
]);

describe('extractJob', () => {
  it('keeps JSON-LD values and lets adapters and generic DOM fill missing fields', () => {
    const doc = htmlDoc([
      scriptJsonLd({ '@type': 'JobPosting', title: 'Structured title', hiringOrganization: { name: 'Structured Co' } }),
      ...adapterDom().querySelectorAll('h1, div, main'),
    ]);
    const result = extractJob(doc, url);
    expect(result.status).toBe('ok');
    expect(result.source).toBe('jsonld');
    expect(result.job).toMatchObject({ title: 'Structured title', company: 'Structured Co', location: 'DOM location', description: 'A detailed remote full-time role.', employment_type: 'full_time', workplace_type: 'remote' });
  });

  it('uses the adapter when JSON-LD is absent and generic fields to fill gaps', () => {
    const result = extractJob(adapterDom(), url);
    expect(result.status).toBe('ok');
    expect(result.source).toBe('adapter');
    expect(result.job?.title).toBe('DOM title');
    expect(result.job?.description).toContain('remote');
  });

  it('returns unsupported when no stage provides a title', () => {
    const result = extractJob(htmlDoc([el('main', {}, 'Only description')]), 'https://example.com/job');
    expect(result).toEqual({ status: 'unsupported', source: 'generic', warnings: [] });
  });
});
