import { extractWithAdapter } from './adapters.js';
import { extractGeneric } from './generic.js';
import { extractFromJsonLd } from './jsonld.js';
import type { DocLike, ExtractedJob, ExtractionResult } from './types.js';

function fillMissing(target: ExtractedJob, source: Partial<ExtractedJob>): void {
  for (const key of Object.keys(source) as (keyof ExtractedJob)[]) {
    const value = source[key];
    if ((target[key] === null || target[key] === undefined || target[key] === '') && value !== null && value !== undefined && value !== '') {
      (target as unknown as Record<string, unknown>)[key] = value;
    }
  }
}

export function extractJob(doc: DocLike, url: string): ExtractionResult {
  const warnings: string[] = [];
  let base: ExtractedJob | null = null;
  let source: ExtractionResult['source'] = 'generic';
  let allThrew = true;

  try {
    base = extractFromJsonLd(doc, url);
    allThrew = false;
    if (base?.title) source = 'jsonld';
  } catch {
    warnings.push('extraction_failed');
  }

  try {
    const adapted = extractWithAdapter(doc, url);
    allThrew = false;
    if (adapted) {
      if (!base) base = adapted.job.title ? adapted.job as ExtractedJob : null;
      else fillMissing(base, adapted.job);
      if (adapted.job.title && source !== 'jsonld') source = 'adapter';
    }
  } catch {
    warnings.push('extraction_failed');
  }

  try {
    const generic = extractGeneric(doc, url);
    allThrew = false;
    if (generic) {
      if (!base) base = generic.title ? generic : null;
      else fillMissing(base, generic);
      if (generic.title && source === 'generic') source = 'generic';
    }
  } catch {
    warnings.push('extraction_failed');
  }

  if (base?.title) return { status: 'ok', job: base, source, warnings };
  if (allThrew) return { status: 'failed', source: 'generic', warnings };
  return { status: 'unsupported', source: 'generic', warnings };
}
