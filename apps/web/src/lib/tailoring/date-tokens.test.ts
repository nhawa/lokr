import { describe, expect, it } from 'vitest';
import { splitSourceDates } from './date-tokens';

describe('splitSourceDates', () => {
  it('splits multiple dates in order and uses identical source formatting', () => {
    expect(splitSourceDates(
      'Education: 2018-2020; course in MAR 2021; work Jan 2022 — present.',
      'Course: Mar 2021\nEducation: 2018 – 2020\nWork: Jan 2022-present',
      'Education',
    )).toEqual([
      { text: 'Education: ', date: false, verified: false },
      { text: '2018 – 2020', date: true, verified: true },
      { text: '; course in ', date: false, verified: false },
      { text: 'Mar 2021', date: true, verified: true },
      { text: '; work ', date: false, verified: false },
      { text: 'Jan 2022-present', date: true, verified: true },
      { text: '.', date: false, verified: false },
    ]);
  });

  it('keeps mismatched dates instead of guessing from the label or another range', () => {
    expect(splitSourceDates('2019–2021 and 2023', 'Education 2018–2020 and 2022', 'Education')).toEqual([
      { text: '2019–2021', date: true, verified: false },
      { text: ' and ', date: false, verified: false },
      { text: '2023', date: true, verified: false },
    ]);
    expect(splitSourceDates('2020', '2019–2020', 'Education')).toEqual([
      { text: '2020', date: true, verified: false },
    ]);
  });

  it('handles year, month-year and numeric month-year ranges', () => {
    expect(splitSourceDates('2017 to 2019 / 03/2020–12/2021 / 2022', '2017 TO 2019; 03/2020 - 12/2021; 2022', '')).toEqual([
      { text: '2017 TO 2019', date: true, verified: true },
      { text: ' / ', date: false, verified: false },
      { text: '03/2020 - 12/2021', date: true, verified: true },
      { text: ' / ', date: false, verified: false },
      { text: '2022', date: true, verified: true },
    ]);
  });

  it('does not extract years from longer numbers, words or invalid numeric dates', () => {
    const text = 'IDs 120204, X2021, 2022abc, 123/2020 and 2023/123; totals 99 and 2500.';
    expect(splitSourceDates(text, text, '')).toEqual([{ text, date: false, verified: false }]);
  });

  it('preserves all non-date text including whitespace and line endings', () => {
    const text = '\r\n  Degree | 2020\r\n- Detail & punctuation.\n';
    const tokens = splitSourceDates(text, '', '');
    expect(tokens).toEqual([
      { text: '\r\n  Degree | ', date: false, verified: false },
      { text: '2020', date: true, verified: false },
      { text: '\r\n- Detail & punctuation.\n', date: false, verified: false },
    ]);
    expect(tokens.map((token) => token.text).join('')).toBe(text);
    expect(splitSourceDates('', '', '')).toEqual([]);
  });
});
