type DateToken = { text: string; date: boolean; verified: boolean };

const year = '(?:19|20)\\d{2}';
const month = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?';
const datePart = `(?:${month}[ \\t]+${year}|(?:0?[1-9]|1[0-2])[/.]${year}|${year})`;
const datePattern = new RegExp(`(?<![\\p{L}\\p{N}])(?<!\\d[/.])${datePart}(?:[ \\t]*(?:[-–—]|\\bto\\b)[ \\t]*(?:${datePart}|present|current|now))?(?![\\p{L}\\p{N}]|[/.]\\d)`, 'giu');

function key(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').replace(/\s*[-–—]\s*/g, '-').trim();
}

/** Split dates without replacing them with different dates inferred from the source. */
export function splitSourceDates(text: string, source: string, label: string): DateToken[] {
  void label;
  const sourceDates = new Map<string, string>();
  for (const match of source.matchAll(datePattern)) {
    const normalized = key(match[0]);
    if (!sourceDates.has(normalized)) sourceDates.set(normalized, match[0]);
  }

  const tokens: DateToken[] = [];
  let end = 0;
  for (const match of text.matchAll(datePattern)) {
    if (match.index > end) tokens.push({ text: text.slice(end, match.index), date: false, verified: false });
    const original = sourceDates.get(key(match[0]));
    tokens.push({ text: original ?? match[0], date: true, verified: original !== undefined });
    end = match.index + match[0].length;
  }
  if (end < text.length) tokens.push({ text: text.slice(end), date: false, verified: false });
  return tokens;
}
