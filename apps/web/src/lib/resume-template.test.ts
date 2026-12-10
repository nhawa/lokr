import { describe, expect, it } from 'vitest';
import { renderResumeTemplate, toResumeTemplateData } from './resume-template';

describe('resume PDF template', () => {
  const markdown = `# Anwar Sandi\nanwar@example.com | Jakarta, Indonesia\n\n## Summary\nPlatform engineer with **reliable systems** experience.\n\n## Experience\n### Example Co. | Senior Engineer | 2024–Present\n- Improved availability to **99.9%**.\n\n## Education\nB.Sc. Computer Science\n\n## Skills\n- TypeScript\n- PostgreSQL`;

  it('preserves section and experience order without interpreting HTML', () => {
    const resume = toResumeTemplateData(markdown);
    expect(resume.name).toBe('Anwar Sandi');
    expect(resume.contact).toContain('anwar@example.com');
    expect(resume.sections.map(section => section.title)).toEqual(['Summary', 'Experience', 'Education', 'Skills']);
    expect(renderResumeTemplate(resume)).toContain('<strong>99.9%</strong>');
    expect(renderResumeTemplate(resume)).toContain('resume-entry-date">2024–Present');
    expect(renderResumeTemplate(resume)).toContain('<span class="resume-entry-detail">Senior Engineer</span>');
    expect(renderResumeTemplate(toResumeTemplateData('# <img src=x>'))).toContain('&lt;img src=x&gt;');
    const html = renderResumeTemplate(toResumeTemplateData('# Candidate\n\n## Experience\n### First role\n- First achievement\n### Second role\n- Second achievement\n\n## Projects\n- Built a tool'));
    expect(html.indexOf('First role')).toBeLessThan(html.indexOf('First achievement'));
    expect(html.indexOf('First achievement')).toBeLessThan(html.indexOf('Second role'));
    expect(html.indexOf('Second role')).toBeLessThan(html.indexOf('Second achievement'));
    expect(html).toContain('Projects');
    expect(html).toContain('Built a tool');
  });

  it('keeps plain text, contact lines, unknown sections, and text before sections', () => {
    const resume = toResumeTemplateData('Ayu Example\nayu@example.test\n+62 123 456 789\n\nA careful engineer.\nSecond introduction line.\n\nEXPERIENCE\nExample Company\n- Built systems\n\nCOMMUNITY WORK\nMentored people');
    expect(resume.name).toBe('Ayu Example');
    expect(resume.contact).toBe('ayu@example.test\n+62 123 456 789');
    expect(resume.sections.map(section => section.title)).toEqual(['', 'EXPERIENCE', 'COMMUNITY WORK']);
    const html = renderResumeTemplate(resume);
    for (const text of ['A careful engineer.', 'Second introduction line.', 'Example Company', 'Built systems', 'Mentored people']) expect(html).toContain(text);
    expect(html.indexOf('Second introduction line.')).toBeLessThan(html.indexOf('EXPERIENCE'));
    const uppercase = toResumeTemplateData('AYU EXAMPLE\n\nayu@example.test\n\nSummary\nEngineer');
    expect(uppercase.name).toBe('AYU EXAMPLE');
    expect(uppercase.contact).toBe('ayu@example.test');
  });

  it('does not invent a name or discard unstructured content', () => {
    for (const text of ['A single unstructured paragraph.', 'First paragraph.\n\nSecond paragraph.', '']) {
      const resume = toResumeTemplateData(text);
      const html = renderResumeTemplate(resume);
      expect(resume.name).toBe('');
      expect(html).not.toContain('Candidate');
      expect(html).not.toContain('No reviewed resume content');
      for (const part of text.split('\n').filter(Boolean)) expect(html).toContain(part);
    }
  });

  it('keeps preamble and arbitrary headings while escaping untrusted HTML', () => {
    const html = renderResumeTemplate(toResumeTemplateData('# Ada Example\nada@example.test\n\nIntro <script>alert(1)</script> & text\n\n## Awards <img src=x>\n- **Winner** & contributor\n\n### Project | Team | 2025\nDetails <b>not HTML</b>'));
    expect(html).toContain('Intro &lt;script&gt;alert(1)&lt;/script&gt; &amp; text');
    expect(html).toContain('Awards &lt;img src=x&gt;');
    expect(html).toContain('<strong>Winner</strong> &amp; contributor');
    expect(html).toContain('Details &lt;b&gt;not HTML&lt;/b&gt;');
    expect(html).not.toContain('<script>');
    expect(html.indexOf('Intro')).toBeLessThan(html.indexOf('Awards'));
  });

  it('separates plain-text roles from adjacent bullets and emphasizes role and skill labels', () => {
    const text = 'EXPERIENCE\nExample Co — Senior Engineer | Jul 2021 – Jul 2026\n- Built **reliable services**.\nExample Co — Engineer | 2019 – 2021\n• Maintained systems.\nAnother Co — Developer | 2017 – 2019\n- Delivered features.\n\nSKILLS\n- Backend: Go, APIs';
    const html = renderResumeTemplate(toResumeTemplateData(text));
    expect(html).toContain('<strong class="resume-entry-title">Example Co — Senior Engineer</strong>');
    expect(html).toContain('<span class="resume-entry-date">2019 – 2021</span>');
    expect(html).toContain('<strong>reliable services</strong>');
    expect(html).toContain('<strong>Backend:</strong> Go, APIs');
    expect(html.indexOf('Built <strong>reliable services')).toBeLessThan(html.indexOf('Example Co — Engineer'));
    expect(html.indexOf('Maintained systems')).toBeLessThan(html.indexOf('Another Co — Developer'));
    expect(html).toContain('<li>Delivered features.</li>');
  });
  it('separates experiences without a heading and aligns education dates', () => {
    const text = 'SUMMARY\nBuilt systems.\n\nAcme — Engineer | 2020–2022\n- Built a queue.\nBeta — Lead | 2022–2024\n- Led a team.\n\nEDUCATION\nExample University | 2012–2017\n\nSKILLS\n- Go';
    const data = toResumeTemplateData(text);
    expect(data.sections.map(section => section.title)).toEqual(['SUMMARY', 'Work Experience', 'EDUCATION', 'SKILLS']);
    const html = renderResumeTemplate(data);
    expect(html).toContain('<span class="resume-entry-date">2020–2022</span>');
    expect(html).toContain('<span class="resume-entry-date">2022–2024</span>');
    expect(html).toContain('<span class="resume-entry-date">2012–2017</span>');
    expect(html.indexOf('Built a queue')).toBeLessThan(html.indexOf('Beta — Lead'));
    expect(html.indexOf('Example University')).toBeLessThan(html.indexOf('2012–2017'));
  });

  it('aligns unambiguous education degree ranges without changing source text or lists', () => {
    const text = '## Education\nExample University\nBachelor Degree, 2012 - 2017\n\nOther University\n\nMaster Degree in Computing, 2018 – 2020\n\nCollege without dates\n\nLegacy University | 2005–2009\n\n- Bachelor Degree, 2000 - 2004\n\nBachelor Degree, 2021\n\n## Summary\nExample University\nBachelor Degree, 2012 - 2017';
    const html = renderResumeTemplate(toResumeTemplateData(text));
    expect(html).toContain('<span>Bachelor Degree, </span><span class="resume-entry-date">2012 - 2017</span>');
    expect(html).toContain('<span>Master Degree in Computing, </span><span class="resume-entry-date">2018 – 2020</span>');
    expect(html).toContain('College without dates');
    expect(html).toContain('<strong class="resume-entry-title">Legacy University |</strong><span class="resume-entry-date">2005–2009</span>');
    expect(html).toContain('<li>Bachelor Degree, 2000 - 2004</li>');
    expect(html).toContain('Bachelor Degree, 2021');
    expect(html).toContain('Example University\nBachelor Degree, 2012 - 2017</p>');
    expect(html.indexOf('Example University')).toBeLessThan(html.indexOf('Other University'));
  });

  it('aligns education ranges for labels in any language without interpreting ambiguous ranges', () => {
    const html = renderResumeTemplate(toResumeTemplateData('## Education\nPoliteknik Example\nDiploma Teknik Informatika, 2012 - 2017\n\nUniversidad Example\nLicenciatura 2018–2020\n\nExample School\nCourse 2001 - 2002, 2003 - 2004'));
    expect(html).toContain('<span>Diploma Teknik Informatika, </span><span class="resume-entry-date">2012 - 2017</span>');
    expect(html).toContain('<span>Licenciatura </span><span class="resume-entry-date">2018–2020</span>');
    expect(html).toContain('Course 2001 - 2002, 2003 - 2004');
  });

  it('aligns a standalone education line', () => {
    const html = renderResumeTemplate(toResumeTemplateData('## Education\nBSc Computer Science, 2012 - 2017'));
    expect(html).toContain('<span>BSc Computer Science, </span><span class="resume-entry-date">2012 - 2017</span>');
  });

  it('escapes HTML in aligned education text and leaves ambiguous ranges as text', () => {
    const html = renderResumeTemplate(toResumeTemplateData('## Education\n&lt;School&gt; & Co\nBachelor Degree <script>, 2012 - 2017\n\nCoursework, 2012 - 2017\n\nBachelor Degree, 2012 - 2017 or 2018'));
    expect(html).toContain('&amp;lt;School&amp;gt; &amp; Co');
    expect(html).toContain('Bachelor Degree &lt;script&gt;, </span><span class="resume-entry-date">2012 - 2017</span>');
    expect(html).toContain('<span>Coursework, </span><span class="resume-entry-date">2012 - 2017</span>');
    expect(html).toContain('Bachelor Degree, 2012 - 2017 or 2018');
    expect(html).not.toContain('<script>');
  });


  it('retains long sections and permits them to break across pages', () => {
    const items = Array.from({ length: 100 }, (_, index) => `- Achievement ${index + 1}`);
    const html = renderResumeTemplate(toResumeTemplateData(`## Experience\n${items.join('\n')}`));
    for (const item of items) expect(html).toContain(item.slice(2));
    expect(html.indexOf('Achievement 1<')).toBeLessThan(html.indexOf('Achievement 100<'));
    expect(html).not.toMatch(/\.resume-section\s*\{[^}]*break-inside:\s*avoid/);
    expect(html).toContain('break-after: avoid');
  });
});
