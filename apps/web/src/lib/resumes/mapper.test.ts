import { describe, expect, it } from 'vitest';

import { extractionFailureCategory } from './mapper';

describe('extractionFailureCategory', () => {
  it('maps transient parser failures to the public processing unavailable category', () => {
    expect(extractionFailureCategory('transient_parser_failure')).toBe('processing_unavailable');
  });

  it.each([null, 'unsupported_document', 'unreadable_document', 'processing_unavailable'])(
    'preserves the public category %s',
    (category) => {
      expect(extractionFailureCategory(category)).toBe(category);
    },
  );

  it('rejects unknown persisted categories', () => {
    expect(() => extractionFailureCategory('unknown_failure')).toThrow('Invalid persisted extraction failure category.');
  });
});
