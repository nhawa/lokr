import { describe, expect, it } from 'vitest';
import { extractGeneric } from './generic.js';
import { el, htmlDoc } from './test-helpers.js';

const url = 'https://company.example/jobs/1';

describe('extractGeneric', () => {
  it('uses h1 and Open Graph metadata and excludes navigation, footer, and related content', () => {
    const doc = htmlDoc([
      el('meta', { property: 'og:site_name', content: 'Example Co' }),
      el('h1', {}, 'Software Engineer'),
      el('main', {}, '', [
        el('nav', {}, 'navigation remote contract'),
        el('p', {}, 'Build reliable products. Full-time role; hybrid work.'),
        el('aside', { class: 'related-jobs' }, 'Related role with salary 999'),
        el('footer', {}, 'footer text'),
      ]),
    ]);
    expect(extractGeneric(doc, url)).toMatchObject({ title: 'Software Engineer', company: 'Example Co', description: 'Build reliable products. Full-time role; hybrid work.', employment_type: 'full_time', workplace_type: 'hybrid' });
  });

  it('chooses the longest usable main/article and supports location and date', () => {
    const doc = htmlDoc([
      el('meta', { property: 'og:locality', content: 'Toronto' }),
      el('article', {}, 'Short text'),
      el('main', {}, 'A much longer job description with remote work and contract terms.'),
      el('time', { datetime: '2026-12-10' }),
    ]);
    expect(extractGeneric(doc, url)).toMatchObject({ description: 'A much longer job description with remote work and contract terms.', location: 'Toronto', workplace_type: 'remote', employment_type: 'contract', posted_at: '2026-12-10' });
  });

  it('returns null without a title or usable content block', () => {
    expect(extractGeneric(htmlDoc([el('nav', {}, 'not a job')]), url)).toBeNull();
  });

  it('falls back to visible body text when there is no main or article', () => {
    const doc = htmlDoc([
      el('body', {}, '', [
        el('h2', {}, 'Product Designer'),
        el('div', {}, '', [
          el('nav', {}, 'navigation chrome'),
          el('p', {}, 'A remote, full-time design role.'),
        ]),
      ]),
    ]);
    expect(extractGeneric(doc, url)).toMatchObject({ title: 'Product Designer', description: expect.stringContaining('full-time design role'), workplace_type: 'remote', employment_type: 'full_time' });
  });
});
