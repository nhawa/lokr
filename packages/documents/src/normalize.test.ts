import { describe, expect, it } from 'vitest';
import { normalizeExtractedText } from './normalize.js';

describe('normalizeExtractedText', () => {
  it('normalizes line endings and Unicode', () => {
    expect(normalizeExtractedText('Cafe\u0301\r\n\r\n\r\nText')).toMatchObject({ text: 'Café\n\nText', truncated: false });
  });
});
