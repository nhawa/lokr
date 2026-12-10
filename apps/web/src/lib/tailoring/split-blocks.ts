import type { TailoredBlock } from './contract';

export type LabeledTailoredBlock = TailoredBlock & { label: string };

const sectionNames: Record<string, string> = {
  summary: 'Summary', 'professional summary': 'Summary', profile: 'Summary',
  experience: 'Work Experience', 'work experience': 'Work Experience',
  'professional experience': 'Work Experience', 'employment history': 'Work Experience',
  education: 'Education', skills: 'Skills', 'technical skills': 'Skills',
  projects: 'Projects', certifications: 'Certifications', certificates: 'Certifications',
  awards: 'Awards', languages: 'Languages', publications: 'Publications',
  'volunteer experience': 'Volunteer Experience',
};

type Heading = { label: string; role: boolean };

function heading(line: string, section: string | null, hasPreviousContent: boolean, separated: boolean): Heading | null {
  const trimmed = line.trim();
  const markdown = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(trimmed);
  const name = (markdown?.[2] ?? trimmed).replace(/:$/, '').trim();
  const known = Object.prototype.hasOwnProperty.call(sectionNames, name.toLowerCase()) ? sectionNames[name.toLowerCase()] : undefined;
  if (known) return { label: known, role: false };
  if (section === 'Work Experience' && markdown?.[1].length === 3) {
    return { label: 'Work Experience', role: true };
  }
  if ((!section || section === 'Summary' || section === 'Work Experience') && /^(?:###\s+)?(?![-*+•]\s).+\s[—–-]\s.+\s\|\s*.*(?:\d{4}|present|current)/i.test(trimmed)) {
    return { label: 'Work Experience', role: true };
  }
  if (markdown) {
    if (!hasPreviousContent) return { label: 'Title', role: false };
    return { label: name, role: false };
  }
  // Unknown plain headings must be visibly distinct, rather than ordinary prose or a person's name.
  if (hasPreviousContent && separated && name.length <= 60 && /[A-Z]/.test(name)
    && (/^[A-Z][A-Z &/+-]*$/.test(name) || /^[A-Za-z][A-Za-z &/+-]*:$/.test(trimmed))) {
    return { label: name, role: false };
  }
  return null;
}

/** Split only at recognizable section and experience boundaries, retaining the original text. */
export function splitTailoredBlocks(blocks: TailoredBlock[]): LabeledTailoredBlock[] {
  const result: LabeledTailoredBlock[] = [];
  const originalLabels: string[] = [];
  let section: string | null = null;
  let hasPreviousContent = false;

  for (const block of blocks) {
    if (block.structure) {
      const label = block.structure.sectionKind === 'header' ? 'Title'
        : block.structure.sectionKind === 'experience' ? 'Work Experience'
        : block.structure.heading ?? 'Section';
      originalLabels.push(label);
      result.push({ ...block, label });
      if (label !== 'Title') section = label;
      hasPreviousContent = true;
      continue;
    }
    const lines = block.text.split('\n');
    const pieces: { text: string; label: string }[] = [];
    let label = section ?? 'Title';
    let current: string[] = [];
    let onlyExperienceHeading = false;
    const flush = () => {
      const text = current.join('\n').trim();
      if (text) pieces.push({ text, label });
      current = [];
    };
    for (const [index, line] of lines.entries()) {
      const found = heading(line, section, hasPreviousContent, index === 0 || !lines[index - 1].trim());
      if (found) {
        // Keep the experience heading with its first role for section-aware previews.
        if (!(found.role && onlyExperienceHeading)) flush();
        label = found.label;
        if (found.label !== 'Title') section = found.label;
        onlyExperienceHeading = !found.role && found.label === 'Work Experience';
      } else if (line.trim()) {
        onlyExperienceHeading = false;
      }
      current.push(line);
      if (line.trim()) hasPreviousContent = true;
    }
    flush();

    originalLabels.push(pieces[0]?.label ?? section ?? 'Title');
    if (pieces.length <= 1) {
      result.push({ ...block, label: originalLabels[originalLabels.length - 1] });
    } else {
      result.push(...pieces.map(piece => ({ ...piece, evidence: null, ...(block.hidden && { hidden: true }) })));
    }
  }

  return result.length > 50
    ? blocks.map((block, index) => ({ ...block, label: originalLabels[index] }))
    : result;
}
