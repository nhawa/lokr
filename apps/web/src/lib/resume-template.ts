export type ResumeSection = {
  title: string;
  blocks: ({ type: 'paragraph'; text: string } | { type: 'entry'; text: string } | { type: 'list'; items: string[] })[];
};

export type ResumeTemplateData = {
  name: string;
  contact: string;
  sections: ResumeSection[];
};


const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]!));

const inline = (value: string) => escapeHtml(value).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

/** Converts plain text or Markdown into ordered sections for preview and export. */
export function toResumeTemplateData(markdown: string): ResumeTemplateData {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const sections: ResumeSection[] = [];
  let current: ResumeSection | undefined;
  let paragraph: string[] = [];
  let name = '';
  const contacts: string[] = [];
  const first = lines.findIndex(line => line.trim());
  const heading = (line: string) => /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
  const plainHeading = (line: string) => {
    const text = line.trim();
    return /^(summary|professional summary|experience|work experience|education|skills|technical skills|projects|certifications)$/i.test(text)
      || (/^[A-Z][A-Z &/,-]{2,}$/.test(text) && /[A-Z]/.test(text));
  };
  const isContact = (line: string) => /@|https?:\/\/|www\.|(?:\+?\d[\d ().-]{6,}\d)/i.test(line);
  let start = first < 0 ? lines.length : first;
  if (first >= 0) {
    const firstHeading = heading(lines[first]);
    const next = lines.slice(first + 1).find(line => line.trim());
    if (firstHeading?.[1] === '#' || (!firstHeading && next && (isContact(next) || (!plainHeading(lines[first]) && (plainHeading(next) || !!heading(next)))))) {
      name = firstHeading ? firstHeading[2].trim() : lines[first].trim();
      start = first + 1;
      while (start < lines.length) {
        if (!lines[start].trim()) {
          const nextLine = lines.slice(start + 1).findIndex(line => line.trim());
          if (nextLine < 0 || !isContact(lines[start + 1 + nextLine])) break;
          start += nextLine + 1;
        }
        if (!isContact(lines[start])) break;
        contacts.push(lines[start].replace(/^\s*[-*+]\s+/, '').trim());
        start++;
      }
    }
  }
  const section = () => {
    if (!current) {
      current = { title: '', blocks: [] };
      sections.push(current);
    }
    return current;
  };
  const flushParagraph = () => {
    if (paragraph.length) section().blocks.push({ type: 'paragraph', text: paragraph.join('\n') });
    paragraph = [];
  };

  for (const line of lines.slice(start)) {
    const match = heading(line);
    const experience = !/^\s*[-*+•]\s/.test(line) && /^(?:\s*###\s+)?\s*.+\s[—–-]\s.+\s\|\s.*(?:19|20)\d{2}/.test(line);
    if (experience && (!current || !current.title || /^(?:(?:work |professional )?experience|summary|professional summary)$/i.test(current.title))) {
      flushParagraph();
      if (!current || !/^(?:work |professional )?experience$/i.test(current.title)) {
        current = { title: 'Work Experience', blocks: [] };
        sections.push(current);
      }
      current.blocks.push({ type: 'entry', text: line.trim().replace(/^###\s+/, '') });
      continue;
    }
    if (match || plainHeading(line)) {
      flushParagraph();
      const title = match ? match[2].trim() : line.trim();
      if (match && match[1].length >= 3 && current) {
        current.blocks.push({ type: 'entry', text: title });
      } else {
        current = { title, blocks: [] };
        sections.push(current);
      }
      continue;
    }
    if (current && /^education$/i.test(current.title) && !/^\s*[-*+•]\s/.test(line) && /\|\s*(?:[A-Za-z]{3,9}\.?\s+)?(?:19|20)\d{2}(?:\s*[-–—]\s*(?:[A-Za-z]{3,9}\.?\s+)?(?:19|20)\d{2})?\s*$/.test(line)) {
      flushParagraph();
      current.blocks.push({ type: 'entry', text: line.trim() });
      continue;
    }
    const listItem = /^\s*[-*+•]\s+(.+)$/.exec(line);
    if (listItem) {
      flushParagraph();
      const blocks = section().blocks;
      const previous = blocks.at(-1);
      if (previous?.type === 'list') previous.items.push(listItem[1].trim());
      else blocks.push({ type: 'list', items: [listItem[1].trim()] });
    } else if (line.trim()) paragraph.push(line.trim());
    else flushParagraph();
  }
  flushParagraph();
  return { name, contact: contacts.join('\n'), sections };
}

export const resumeTemplateCss = `
  @page { size: Letter; margin: 0.68in 0.72in; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #fff; color: #111; }
  .resume-document { max-width: 7.06in; margin: 0 auto; color: #111; font-family: Arial, Helvetica, sans-serif; font-size: 10.15pt; line-height: 1.34; }
  .resume-header { padding: 0 0 14pt; text-align: center; }
  .resume-name { margin: 0; font-size: 18pt; font-weight: 700; letter-spacing: .01em; line-height: 1.08; }
  .resume-contact { margin: 5pt 0 0; font-size: 9.5pt; line-height: 1.25; }
  .resume-section { margin: 0 0 13pt; }
  .resume-section-heading { margin: 0 0 6pt; padding: 0 0 3pt; border-bottom: .6pt solid #111; font-size: 10.4pt; font-weight: 700; letter-spacing: .035em; line-height: 1.15; text-transform: uppercase; break-after: avoid; page-break-after: avoid; }
  .resume-paragraph { margin: 0 0 6pt; white-space: pre-line; overflow-wrap: anywhere; orphans: 3; widows: 3; }
  .resume-paragraph:last-of-type { margin-bottom: 0; }
  .resume-entry { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12pt; margin: 12pt 0 4pt; break-after: avoid; page-break-after: avoid; }
  .resume-entry:first-of-type { margin-top: 0; }
  .resume-entry-copy { display: grid; gap: 1pt; }
  .resume-entry-title { font-weight: 700; }
  .resume-entry-detail, .resume-entry-date { font-size: 9.5pt; }
  .resume-entry-date { text-align: right; overflow-wrap: anywhere; }
  .resume-education-line { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12pt; }
  .resume-contact { white-space: pre-line; overflow-wrap: anywhere; }
  .resume-list { margin: 6pt 0 0; padding: 0 0 0 17pt; }
  .resume-list li { margin: 0 0 5pt; padding-left: 1pt; overflow-wrap: anywhere; orphans: 2; widows: 2; }
  .resume-list li:last-child { margin-bottom: 0; }
  .resume-document strong { font-weight: 700; }
  @media screen { .resume-document { min-height: 9.64in; padding: .68in .72in; background: #fff; box-shadow: 0 8px 28px rgba(0, 0, 0, .12); } }
  @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } .resume-document { max-width: none; } }
`;

export function renderResumeTemplate(data: ResumeTemplateData): string {
  const renderEntry = (entry: string, experience: boolean) => {
    const values = entry.split('|').map(value => value.trim());
    if (values.length === 2 && /(?:19|20)\d{2}/.test(values[1])) return `<div class="resume-entry"><strong class="resume-entry-title">${inline(values[0])}${experience ? '' : ' |'}</strong><span class="resume-entry-date">${inline(values[1])}</span></div>`;
    if (values.length < 3) return `<div class="resume-entry"><strong class="resume-entry-title">${inline(entry)}</strong></div>`;
    const title = values[0]; const date = values.at(-1)!; const detail = values.slice(1, -1).join(' | ');
    return `<div class="resume-entry"><div class="resume-entry-copy"><strong class="resume-entry-title">${inline(title)} |</strong><span class="resume-entry-detail">${inline(detail)}${experience ? '' : ' |'}</span></div><time class="resume-entry-date">${inline(date)}</time></div>`;
  };
  const renderParagraph = (text: string, education: boolean) => {
    const lines = text.split('\n');
    return `<p class="resume-paragraph">${lines.map(line => {
      const degree = education && /^(.{1,80}?)(?:,\s*|\s+)((?:19|20)\d{2}\s*[-–—]\s*(?:19|20)\d{2})$/.exec(line);
      if (!degree || !/\p{L}/u.test(degree[1]) || /(?:19|20)\d{2}\s*[-–—]\s*(?:19|20)\d{2}/.test(degree[1])) return inline(line);
      const dateStart = line.length - degree[2].length;
      return `<span class="resume-education-line"><span>${inline(line.slice(0, dateStart))}</span><span class="resume-entry-date">${inline(degree[2])}</span></span>`;
    }).join('\n')}</p>`;
  };
  const sections = data.sections.map(section => `<section class="resume-section">${section.title ? `<h2 class="resume-section-heading">${inline(section.title)}</h2>` : ''}${section.blocks.map(block => block.type === 'entry' ? renderEntry(block.text, /^(?:(?:work |professional )?experience|employment history|work history)$/i.test(section.title)) : block.type === 'paragraph' ? renderParagraph(block.text, /^education$/i.test(section.title)) : `<ul class="resume-list">${block.items.map(item => {
    const skill = /^(?:technical )?skills$/i.test(section.title) && /^([^:]{1,60}):\s+(.+)$/.exec(item);
    return `<li>${skill ? `<strong>${inline(skill[1])}:</strong> ${inline(skill[2])}` : inline(item)}</li>`;
  }).join('')}</ul>`).join('')}</section>`).join('');
  return `<style>${resumeTemplateCss}</style><main class="resume-document" aria-label="Resume preview">${data.name || data.contact ? `<header class="resume-header">${data.name ? `<h1 class="resume-name">${inline(data.name)}</h1>` : ''}${data.contact ? `<p class="resume-contact">${inline(data.contact)}</p>` : ''}</header>` : ''}${sections}</main>`;
}
