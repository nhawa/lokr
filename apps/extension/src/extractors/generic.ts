import type { DocElement, DocLike, ExtractedJob } from './types.js';
import { normalizeSourceUrl, sourcePlatformForUrl } from './url.js';

const EXCLUDED_TAGS = new Set(['NAV', 'HEADER', 'FOOTER', 'ASIDE', 'SCRIPT', 'STYLE']);
const EXCLUDED_NAME = /ad|related|recommend|sidebar|footer/i;

function clean(value: string | null | undefined): string | null {
  const cleaned = (value ?? '').replace(/\s+/g, ' ').trim();
  return cleaned || null;
}

function isExcluded(el: DocElement): boolean {
  const tag = el.tagName.toUpperCase();
  const name = `${el.getAttribute('class') ?? ''} ${el.getAttribute('id') ?? ''}`;
  return EXCLUDED_TAGS.has(tag) || EXCLUDED_NAME.test(name);
}

function visibleText(el: DocElement): string {
  if (isExcluded(el)) return '';
  if (el.ownText !== undefined) {
    return clean([el.ownText, ...Array.from(el.children, visibleText)].join(' ')) ?? '';
  }
  let own = el.textContent ?? '';
  const visibleChildren: string[] = [];
  for (const child of Array.from(el.children)) {
    const rawChildText = child.textContent ?? '';
    const index = own.indexOf(rawChildText);
    if (index >= 0) own = own.slice(0, index) + own.slice(index + rawChildText.length);
    const childText = visibleText(child);
    if (childText) visibleChildren.push(childText);
  }
  return clean([own, ...visibleChildren].join(' ')) ?? '';
}

function firstText(doc: DocLike, selector: string): string | null {
  for (const el of doc.querySelectorAll(selector)) {
    const value = clean(el.textContent);
    if (value) return value;
  }
  return null;
}

function metaValue(doc: DocLike, selector: string): string | null {
  return clean(doc.querySelector(selector)?.getAttribute('content'));
}

function parseDate(raw: string | null): string | null {
  return raw && /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(raw) && !Number.isNaN(Date.parse(raw)) ? raw : null;
}

export function extractGeneric(doc: DocLike, url: string): ExtractedJob | null {
  try {
    const title = firstText(doc, 'h1') ?? firstText(doc, 'h2');
    let candidates = [...doc.querySelectorAll('main, article')]
      .map((el) => ({ el, text: visibleText(el) }))
      .filter(({ text }) => text.length > 0);
    // SPA pages often have no <main>/<article>; last resort is the visible
    // page body (nav/header/footer/aside are already excluded above).
    if (!candidates.length) {
      const body = doc.querySelector('body');
      const text = body ? visibleText(body) : '';
      if (text) candidates = [{ el: body as DocElement, text }];
    }
    const block = candidates.sort((a, b) => b.text.length - a.text.length)[0];
    if (!title && !block) return null;
    const description = block?.text ?? null;
    const lower = description?.toLowerCase() ?? '';
    const employment = /full[ -]?time/i.test(lower) ? 'full_time'
      : /part[ -]?time/i.test(lower) ? 'part_time'
      : /\bcontract(?:or)?\b/i.test(lower) ? 'contract' : null;
    const workplace = /\bremote\b/i.test(lower) ? 'remote'
      : /\bhybrid\b/i.test(lower) ? 'hybrid'
      : /on[ -]?site/i.test(lower) ? 'on_site' : null;
    let posted: string | null = null;
    for (const el of doc.querySelectorAll('[datetime], [class]')) {
      const cls = el.getAttribute('class') ?? '';
      if (el.getAttribute('datetime') !== null || /datePosted|posted-date/i.test(cls)) {
        posted = parseDate(el.getAttribute('datetime') ?? el.textContent);
        if (posted) break;
      }
    }
    return {
      title: title ?? '',
      company: metaValue(doc, 'meta[property="og:site_name"]') ?? firstText(doc, '[data-company], .company-name'),
      location: metaValue(doc, 'meta[property="og:locality"]') ?? firstText(doc, '[data-location], .job-location, .location'),
      description,
      employment_type: employment,
      workplace_type: workplace,
      posted_at: posted,
      source_url: normalizeSourceUrl(url),
      source_platform: sourcePlatformForUrl(url),
    };
  } catch {
    return null;
  }
}
