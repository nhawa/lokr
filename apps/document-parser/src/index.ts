import { MAX_DOCUMENT_BYTES, MAX_EXTRACTED_CHARACTERS } from '@lokr/documents/contracts';

export const PARSER_MAX_CHILDREN = 2;
export const PARSER_MAX_QUEUE = 8;
export const PARSER_TIMEOUT_MS = 30_000;

export function parserLimits() {
  return { inputBytes: MAX_DOCUMENT_BYTES, outputCharacters: MAX_EXTRACTED_CHARACTERS, children: PARSER_MAX_CHILDREN, queue: PARSER_MAX_QUEUE, timeoutMs: PARSER_TIMEOUT_MS };
}
