type Header = { company: string; role: string; date: string; dateStart: number };

// Require a complete date range so that descriptions or locations are not mistaken for dates.
const datePart = '(?:\\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?\\s+)?(?:\\d{1,2}[/.])?\\d{4}|present|current|now';
const dateRange = `(?:${datePart})\\s*(?:[–—-]|\\bto\\b)\\s*(?:${datePart})`;
const headerPattern = new RegExp(`^(?:\\s*###\\s+)?(.+?)\\s+[—–-]\\s+(.+?)\\s*\\|\\s*(${dateRange})(\\s*)$`, 'i');
const rolePattern = new RegExp(`^\\s*(.+?)(?:\\s*\\|\\s*|\\s+)(${dateRange})(\\s*)$`, 'i');
const sectionPattern = /^\s*(?:#{1,2}\s+)?(?:work experience|experience|professional experience|employment history)\s*:?\s*#*\s*$/i;

function header(line: string): Header | null {
  const match = headerPattern.exec(line);
  if (!match) return null;
  return { company: match[1], role: match[2], date: match[3], dateStart: line.length - match[3].length - match[4].length };
}

function key(value: string): string {
  return value.replace(/^\s*#{1,6}\s+/, '').replace(/\*{1,3}/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Match a draft role only when exactly one source entry supplies its dates. */
export function sourceExperienceHeader(text: string, source: string): { prefix: string; description: string; verified: boolean } | null {
  const lines = text.match(/[^\r\n]*(?:\r\n|\n|$)/g)?.filter(Boolean) ?? [];
  let index = 0;
  const lineText = (line: string) => line.replace(/\r?\n$/, '');
  if (lines[index] && sectionPattern.test(lineText(lines[index]))) {
    index++;
    while (lines[index] && !lineText(lines[index]).trim()) index++;
  }
  if (!lines[index]) return null;
  const draftLine = lineText(lines[index]);
  const draft = header(draftLine);
  if (!draft) return null;

  const company = key(draft.company);
  const role = key(draft.role);
  const matches: string[] = [];
  const sourceLines = source.split(/\r?\n/);
  for (let i = 0; i < sourceLines.length; i++) {
    const entry = rolePattern.exec(sourceLines[i].replace(/\*{1,3}/g, '').trim());
    if (entry) {
      const title = entry[1];
      for (let split = 0; split < title.length; split++) {
        if ('-–—'.includes(title[split]) && key(title.slice(0, split)) === company && key(title.slice(split + 1)) === role) {
          matches.push(entry[2]);
          break;
        }
      }
    }
    if (key(sourceLines[i]) === company) {
      for (let j = i + 1; j < sourceLines.length && j <= i + 50; j++) {
        const line = sourceLines[j].replace(/\*{1,3}/g, '').trim();
        if (key(line) === company || /^#{1,2}\s+/.test(line) || sectionPattern.test(line)) break;
        const next = rolePattern.exec(line);
        if (next && key(next[1]) === role) matches.push(next[2]);
      }
    }
  }

  const verified = matches.length === 1;
  const updated = verified
    ? draftLine.slice(0, draft.dateStart) + matches[0] + draftLine.slice(draft.dateStart + draft.date.length)
    : draftLine;
  const ending = lines[index].slice(draftLine.length) || '\n';
  return { prefix: lines.slice(0, index).join('') + updated + ending, description: lines.slice(index + 1).join(''), verified };
}
