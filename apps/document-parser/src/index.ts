import { MAX_EXTRACTED_CHARACTERS } from '@lokr/documents/contracts';

export const PARSER_MAX_CHILDREN = 1;
export const PARSER_MAX_QUEUE = 0;
export const PARSER_TIMEOUT_MS = 30_000;

export function parserLimits() {
  return { inputBytes: 10 * 1024 * 1024, outputCharacters: MAX_EXTRACTED_CHARACTERS, children: PARSER_MAX_CHILDREN, queue: PARSER_MAX_QUEUE, timeoutMs: PARSER_TIMEOUT_MS };
}
