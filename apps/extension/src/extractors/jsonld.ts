import type { DocLike, ExtractedJob } from './types.js';
import { normalizeEmploymentType, normalizeSourceUrl, normalizeWorkplaceType, sourcePlatformForUrl } from './url.js';

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function text(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const out = String(value).replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/gi, '&').replace(/\s+/g, ' ').trim();
  return out || null;
}

function first(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

function locationText(value: unknown): string | null {
  const candidate = asRecord(first(value));
  const address = asRecord(candidate?.address) ?? candidate;
  if (!address) return text(first(value));
  const parts = [address.addressLocality, address.addressRegion, address.addressCountry]
    .map((part) => typeof part === 'string' ? part : asRecord(part)?.name)
    .filter((part): part is string => typeof part === 'string' && !!part.trim())
    .map((part) => part.trim());
  return parts.length ? parts.join(', ') : null;
}

function salaryText(value: unknown): string | null {
  const salary = asRecord(value);
  if (!salary) return text(value);
  const val = asRecord(salary.value);
  const min = salary.valueMin ?? val?.minValue;
  const max = salary.valueMax ?? val?.maxValue;
  const single = typeof salary.value === 'string' || typeof salary.value === 'number' ? salary.value : val?.value;
  const amount = min != null && max != null ? `${min}–${max}` : min != null ? String(min) : max != null ? String(max) : single != null ? String(single) : null;
  if (!amount) return null;
  const unit = text(salary.unitText ?? val?.unitText);
  const currency = text(salary.currency);
  return [amount, unit, currency].filter(Boolean).join(' ');
}

function candidates(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.flatMap(candidates);
  const record = asRecord(value);
  if (!record) return [];
  const nested = Array.isArray(record['@graph']) ? record['@graph'].flatMap(candidates) : [];
  return [record, ...nested];
}

export function extractFromJsonLd(doc: DocLike, url: string): ExtractedJob | null {
  try {
    const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      let parsed: unknown;
      try { parsed = JSON.parse(script.textContent ?? ''); } catch { continue; }
      for (const item of candidates(parsed)) {
        const types = Array.isArray(item['@type']) ? item['@type'] : [item['@type']];
        if (!types.some((type) => typeof type === 'string' && type.toLowerCase().includes('jobposting'))) continue;
        const title = text(item.title);
        if (!title) continue;
        const org = asRecord(item.hiringOrganization);
        const employment = text(first(item.employmentType));
        const rawWorkplace = text(item.jobLocationType);
        const posted = text(item.datePosted);
        const parsedDate = posted && /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(posted) && !Number.isNaN(Date.parse(posted)) ? posted : null;
        return {
          title,
          company: text(org?.name),
          location: locationText(item.jobLocation),
          employment_type: employment ? normalizeEmploymentType(employment) : null,
          workplace_type: rawWorkplace?.toUpperCase() === 'TELECOMMUTE' ? 'remote' : normalizeWorkplaceType(rawWorkplace),
          salary: salaryText(item.baseSalary),
          description: text(item.description),
          posted_at: parsedDate,
          source_url: normalizeSourceUrl(url),
          source_platform: sourcePlatformForUrl(url),
        };
      }
    }
  } catch {
    return null;
  }
  return null;
}
