import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';

import { Parser } from 'htmlparser2';
import * as ipaddr from 'ipaddr.js';

const MAX_BYTES = 1_000_000;
const TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 5;

export class ImportError extends Error {
  constructor(public readonly reason: 'invalid_url' | 'unavailable' | 'unsupported' | 'too_large') {
    super(reason);
  }
}

function publicAddress(address: string): boolean {
  if (!isIP(address)) return false;
  const ip = ipaddr.parse(address);
  if (ip.range() !== 'unicast') return false;
  // Limit IPv6 to global unicast and exclude IETF protocol assignments and 6to4.
  if (ip.kind() === 'ipv6') {
    return ip.match(ipaddr.IPv6.parse('2000::'), 3)
      && !ip.match(ipaddr.IPv6.parse('2001::'), 23)
      && !ip.match(ipaddr.IPv6.parse('2002::'), 16);
  }
  return true;
}

function parseUrl(value: string, base?: URL): URL {
  let url: URL;
  try { url = new URL(value, base); } catch { throw new ImportError('invalid_url'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.href.length > 2048) {
    throw new ImportError('invalid_url');
  }
  return url;
}

async function resolveAddress(url: URL, signal: AbortSignal): Promise<{ address: string; family: number }> {
  if (signal.aborted) throw new ImportError('unavailable');
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(hostname) ? [{ address: hostname, family: isIP(hostname) }] : await Promise.race([
    lookup(hostname, { all: true }),
    new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new ImportError('unavailable')), { once: true })),
  ]);
  if (!addresses.length || addresses.some(({ address }) => !publicAddress(address))) throw new ImportError('invalid_url');
  return addresses[0];
}

function retrieve(url: URL, address: { address: string; family: number }, signal: AbortSignal): Promise<{ location?: string; html?: string }> {
  return new Promise((resolve, reject) => {
    const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
      agent: false,
      signal,
      family: address.family,
      // Pin the validated address while retaining the original hostname for Host and TLS verification.
      lookup: (_hostname, _options, callback) => callback(null, address.address, address.family),
      headers: { accept: 'text/html,application/xhtml+xml', 'accept-encoding': 'identity', 'user-agent': 'Lokr-Job-Import/1.0' },
    }, (response) => {
      const status = response.statusCode ?? 0;
      if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
        response.destroy();
        resolve({ location: response.headers.location });
        return;
      }
      if (status < 200 || status >= 300) { response.destroy(); reject(new ImportError('unavailable')); return; }
      const contentType = (response.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase();
      if (!['text/html', 'application/xhtml+xml'].includes(contentType) || (response.headers['content-encoding'] && response.headers['content-encoding'] !== 'identity')) {
        response.destroy(); reject(new ImportError('unsupported')); return;
      }
      if (Number(response.headers['content-length']) > MAX_BYTES) { response.destroy(); reject(new ImportError('too_large')); return; }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BYTES) { response.destroy(); reject(new ImportError('too_large')); }
        else chunks.push(chunk);
      });
      response.on('end', () => resolve({ html: Buffer.concat(chunks).toString('utf8') }));
      response.on('error', reject);
      response.on('aborted', () => reject(new ImportError('unavailable')));
    });
    request.on('error', reject);
    request.end();
  });
}

function textFromHtml(html: string): string {
  let text = '';
  let hidden = 0;
  const blocks = new Set(['p', 'div', 'br', 'li', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'section', 'tr']);
  const parser = new Parser({
    onopentag(name) {
      if (name === 'script' || name === 'style') hidden++;
      else if (!hidden && blocks.has(name)) text += '\n';
    },
    ontext(value) { if (!hidden) text += value; },
    onclosetag(name) {
      if (name === 'script' || name === 'style') hidden--;
      else if (!hidden && blocks.has(name)) text += '\n';
    },
  });
  parser.end(html);
  return text.replace(/\0/g, '').replace(/[\t\r\f ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

type JobData = { title: string; company: string; description: string };

export function extractJobPosting(html: string): JobData {
  const scripts: string[] = [];
  const meta: Record<string, string> = {};
  let script: string | null = null;
  const parser = new Parser({
    onopentag(name, attrs) {
      if (name === 'script' && attrs.type?.split(';', 1)[0].trim().toLowerCase() === 'application/ld+json') script = '';
      if (name === 'meta') {
        const key = (attrs.property || attrs.name || '').toLowerCase();
        if (key && attrs.content && !meta[key]) meta[key] = attrs.content;
      }
    },
    ontext(value) { if (script !== null) script += value; },
    onclosetag(name) { if (name === 'script' && script !== null) { scripts.push(script); script = null; } },
  });
  parser.end(html);
  let posting: Record<string, unknown> | undefined;
  for (const source of scripts) {
    let root: unknown;
    try { root = JSON.parse(source); } catch { continue; }
    const queue: unknown[] = [root];
    while (queue.length) {
      const item = queue.pop();
      if (Array.isArray(item)) { for (const entry of item) queue.push(entry); continue; }
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const types = Array.isArray(obj['@type']) ? obj['@type'] : [obj['@type']];
      if (types.some((type) => typeof type === 'string' && (type === 'JobPosting' || type === 'https://schema.org/JobPosting' || type === 'http://schema.org/JobPosting'))) { posting = obj; break; }
      if (obj['@graph']) queue.push(obj['@graph']);
    }
    if (posting) break;
  }
  const company = posting?.hiringOrganization;
  const str = (value: unknown) => typeof value === 'string' ? value : '';
  return {
    title: textFromHtml(str(posting?.title) || meta['og:title'] || '').slice(0, 200),
    company: textFromHtml(company && typeof company === 'object' && !Array.isArray(company) ? str((company as Record<string, unknown>).name) : str(company)).slice(0, 200),
    description: textFromHtml(str(posting?.description) || meta.description || meta['og:description'] || '').slice(0, 100_000),
  };
}

export async function importJob(value: string): Promise<JobData> {
  let url = parseUrl(value);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
      const address = await resolveAddress(url, controller.signal);
      const result = await retrieve(url, address, controller.signal);
      if (result.location) {
        if (redirects === MAX_REDIRECTS) throw new ImportError('unavailable');
        url = parseUrl(result.location, url);
        continue;
      }
      return extractJobPosting(result.html ?? '');
    }
    throw new ImportError('unavailable');
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError('unavailable');
  } finally {
    clearTimeout(timeout);
  }
}
