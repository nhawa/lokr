import type { EmploymentType, SourcePlatform } from './types.js';

const EMPLOYMENT: Record<string, EmploymentType> = {
  'full-time': 'full_time', fulltime: 'full_time', full_time: 'full_time',
  'part-time': 'part_time', parttime: 'part_time', part_time: 'part_time',
  contract: 'contract', contractor: 'contract', internship: 'internship', intern: 'internship',
  temporary: 'temporary', temp: 'temporary',
};

export function normalizeSourceUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = '';
    for (const key of [...parsed.searchParams.keys()]) {
      if (/^utm_/i.test(key) || key === 'refId' || key === 'trk' || key === 'position') parsed.searchParams.delete(key);
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

export function sourcePlatformForUrl(url: string): SourcePlatform {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) return 'linkedin';
    if (host === 'jobstreet.com' || host.endsWith('.jobstreet.com') || host === 'jobstreet.co.id' || host.endsWith('.jobstreet.co.id')) return 'jobstreet';
    if (host === 'indeed.com' || host.endsWith('.indeed.com') || host === 'indeed.co.id' || host.endsWith('.indeed.co.id')) return 'indeed';
    if (host === 'glints.com' || host.endsWith('.glints.com')) return 'glints';
    return 'other';
  } catch {
    return 'other';
  }
}

export function normalizeEmploymentType(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const key = raw.trim().toLowerCase().replace(/\s+/g, '_');
  return EMPLOYMENT[key] ?? 'other';
}

export function normalizeWorkplaceType(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const key = raw.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  if (key === 'remote' || key === 'telecommute' || key === 'work from home') return 'remote';
  if (key === 'hybrid') return 'hybrid';
  if (key === 'on site' || key === 'onsite' || key === 'in office') return 'on_site';
  return null;
}
