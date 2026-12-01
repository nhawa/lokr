import { MAX_EXTRACTED_CHARACTERS, MAX_EXTRACTED_TEXT_BYTES, type DocumentParseResult } from './contracts.js';

export function normalizeExtractedText(input: string): DocumentParseResult {
  const normalized = input.replace(/\r\n?/g, '\n').normalize('NFC').replace(/\n{3,}/g, '\n\n').trim();
  const encoder = new TextEncoder();
  let text = normalized.slice(0, MAX_EXTRACTED_CHARACTERS);
  let truncated = text.length !== normalized.length;
  while (encoder.encode(text).byteLength > MAX_EXTRACTED_TEXT_BYTES) {
    text = text.slice(0, -1);
    truncated = true;
  }
  return { text, truncated, byteLength: encoder.encode(text).byteLength };
}
