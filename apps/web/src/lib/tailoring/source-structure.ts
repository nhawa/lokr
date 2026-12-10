type Section = { name: string; start: number; end: number };

const aliases: Record<string, string> = {
  summary: 'summary', 'professional summary': 'summary', 'career summary': 'summary',
  profile: 'summary', 'professional profile': 'summary', 'personal profile': 'summary',
  experience: 'experience', 'work experience': 'experience', 'professional experience': 'experience',
  'employment history': 'experience', 'work history': 'experience',
  education: 'education', 'education and training': 'education',
  skill: 'skills', skills: 'skills', skilll: 'skills', 'technical skills': 'skills',
  'core skills': 'skills', 'key skills': 'skills', 'core competencies': 'skills',
  projects: 'projects', 'personal projects': 'projects',
  certifications: 'certifications', certification: 'certifications', certificates: 'certifications',
  awards: 'awards', honors: 'awards', honours: 'awards',
  languages: 'languages', publications: 'publications',
  'volunteer experience': 'volunteer experience', 'volunteer work': 'volunteer experience',
};

export function isSkillsHeading(heading: string | null): boolean {
  return heading !== null && aliases[heading.replace(/\s*:\s*$/, '').trim().replace(/\s+/g, ' ').toLowerCase()] === 'skills';
}

export function isSummaryHeading(heading: string | null): boolean {
  return heading !== null && aliases[heading.replace(/\s*:\s*$/, '').trim().replace(/\s+/g, ' ').toLowerCase()] === 'summary';
}

function sections(lines: string[]): Section[] {
  const result: Section[] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    const markdown = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(raw);
    const name = (markdown?.[2] ?? raw)
      .replace(/^(?:\*\*|__)(.+?)(?:\*\*|__)$/, '$1')
      .replace(/\s*:\s*$/, '').trim().replace(/\s+/g, ' ');
    const normalized = name.toLowerCase();
    const known = Object.prototype.hasOwnProperty.call(aliases, normalized) ? aliases[normalized] : undefined;
    // Unknown headings need an obvious visual distinction. Deeper Markdown headings
    // commonly denote roles, not sections, even when the role is capitalized.
    const unknown = !known && (!markdown || markdown[1].length <= 2)
      && (i === 0 || !lines[i - 1].trim())
      && name.length <= 60 && /^[A-Z][A-Z &/+\-]*$/.test(name)
      && /[A-Z]{2}/.test(name) && name.split(' ').length <= 6;
    if (!known && !unknown) continue;
    if (result.length) result[result.length - 1].end = i;
    result.push({ name: known ?? normalized, start: i, end: lines.length });
  }
  return result;
}

/** Reject recognizable section-order changes and removal or flattening of source bullets. */
export function preservesSourceStructure(source: string, blocks: { text: string }[], options?: { allowAdditionalSkillBullets?: boolean }): boolean {
  const sourceLines = source.split(/\r?\n/);
  const sourceSections = sections(sourceLines);
  const draftLines = blocks.map(block => block.text).join('\n\n').split(/\r?\n/);
  const draftSections = sections(draftLines);

  // Repeated source headings are ambiguous: there is no reliable one-to-one mapping.
  if (sourceSections.length >= 2 && new Set(sourceSections.map(section => section.name)).size === sourceSections.length) {
    let previous = -1;
    for (const section of sourceSections) {
      const index = draftSections.findIndex(draft => draft.name === section.name);
      if (index <= previous || draftSections.findIndex((draft, i) => i > index && draft.name === section.name) !== -1) return false;
      previous = index;
    }
  }

  for (const section of sourceSections) {
    if (sourceSections.filter(item => item.name === section.name).length !== 1) continue;
    const matching = draftSections.filter(item => item.name === section.name);
    if (matching.length !== 1) continue;
    const sourceCount = sourceLines.slice(section.start + 1, section.end)
      .filter(line => /^\s*(?:[-*+•‣▪◦]|\d+[.)])\s+\S/.test(line)).length;
    const draftCount = draftLines.slice(matching[0].start + 1, matching[0].end)
      .filter(line => /^\s*(?:[-*+•‣▪◦]|\d+[.)])\s+\S/.test(line)).length;
    if (sourceCount > 0 && (options?.allowAdditionalSkillBullets && section.name === 'skills' ? draftCount < sourceCount : draftCount !== sourceCount)) return false;
  }
  return true;
}
