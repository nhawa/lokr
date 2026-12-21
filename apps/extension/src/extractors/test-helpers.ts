import type { DocElement, DocLike } from './types.js';

type Attrs = Record<string, string>;

export interface FakeElement extends DocElement {
  attrs: Attrs;
  ownText: string;
  children: FakeElement[];
}

function parseSelector(sel: string): { tag?: string; className?: string; id?: string; attrName?: string; attrValue?: string } {
  const m = /^([a-zA-Z][\w-]*)?(?:\.([\w-]+))?(?:#([\w-]+))?(?:\[([\w-]+)(?:="([^"]*)")?\])?$/.exec(sel.trim());
  if (!m) return {};
  return { tag: m[1]?.toLowerCase(), className: m[2], id: m[3], attrName: m[4], attrValue: m[5] };
}

function matches(el: FakeElement, sel: string): boolean {
  const p = parseSelector(sel);
  if (p.tag && el.tagName.toLowerCase() !== p.tag) return false;
  if (p.className) {
    const classes = (el.attrs.class ?? '').split(/\s+/);
    if (!classes.includes(p.className)) return false;
  }
  if (p.id && el.attrs.id !== p.id) return false;
  if (p.attrName) {
    const v = el.attrs[p.attrName];
    if (v === undefined) return false;
    if (p.attrValue !== undefined && v !== p.attrValue) return false;
  }
  return true;
}

function collect(root: FakeElement, out: FakeElement[] = []): FakeElement[] {
  for (const c of root.children) {
    out.push(c);
    collect(c, out);
  }
  return out;
}

function queryAll(root: FakeElement, selector: string): FakeElement[] {
  const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
  const results: FakeElement[] = [];
  const seen = new Set<FakeElement>();
  for (const part of parts) {
    const segments = part.split(/\s+/).filter(Boolean);
    if (segments.length === 1) {
      for (const el of collect(root)) {
        if (matches(el, segments[0]) && !seen.has(el)) { seen.add(el); results.push(el); }
      }
    } else if (segments.length === 2) {
      for (const el of collect(root)) {
        if (matches(el, segments[0])) {
          for (const sub of collect(el)) {
            if (matches(sub, segments[1]) && !seen.has(sub)) { seen.add(sub); results.push(sub); }
          }
        }
      }
    }
    // deeper selectors unsupported by this fake; tests use <= 2 segments
  }
  return results;
}

export function el(tag: string, attrs: Attrs = {}, text = '', children: FakeElement[] = []): FakeElement {
  const node: FakeElement = {
    tagName: tag.toUpperCase(),
    attrs,
    ownText: text,
    children,
    get textContent() {
      return this.ownText + this.children.map((c) => c.textContent).join('');
    },
    getAttribute(name: string) {
      return this.attrs[name] ?? null;
    },
    querySelectorAll(selector: string) {
      return queryAll(this, selector);
    },
    querySelector(selector: string) {
      return queryAll(this, selector)[0] ?? null;
    },
  };
  return node;
}

export function makeDoc(root: FakeElement): DocLike {
  return {
    querySelectorAll: (selector) => queryAll(root, selector),
    querySelector: (selector) => queryAll(root, selector)[0] ?? null,
  };
}

export function htmlDoc(children: FakeElement[]): DocLike {
  return makeDoc(el('html', {}, '', children));
}

export function scriptJsonLd(json: unknown): FakeElement {
  return el('script', { type: 'application/ld+json' }, typeof json === 'string' ? json : JSON.stringify(json));
}
