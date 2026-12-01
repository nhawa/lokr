import { normalizeExtractedText } from '@lokr/documents/normalize';
import type { DocumentParseResult } from '@lokr/documents/contracts';

/** Validates parser-output normalization before it may be persisted by a worker. */
export function normalizeParserOutput(text: string): DocumentParseResult {
  return normalizeExtractedText(text);
}
