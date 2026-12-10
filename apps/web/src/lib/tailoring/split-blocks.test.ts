import { describe, expect, it } from 'vitest';
import { splitTailoredBlocks } from './split-blocks';

const evidence = 'Synthetic source evidence';

describe('splitTailoredBlocks', () => {
  it('splits a multi-section document and keeps the experience heading with the first role', () => {
    const text = [
      'Alex Example\nSoftware Engineer',
      '## Summary\nBuilds reliable systems.',
      'Work Experience\nAcme — Engineer | 2020–2022\n- Built a queue.\nBeta — Lead | 2022–Present\n- Led a team.',
      'Education\nExample University',
      'Skills\nTypeScript, SQL',
    ].join('\n\n');
    const result = splitTailoredBlocks([{ text, evidence }]);
    expect(result).toEqual([
      { text: 'Alex Example\nSoftware Engineer', label: 'Title', evidence: null },
      { text: '## Summary\nBuilds reliable systems.', label: 'Summary', evidence: null },
      { text: 'Work Experience\nAcme — Engineer | 2020–2022\n- Built a queue.', label: 'Work Experience', evidence: null },
      { text: 'Beta — Lead | 2022–Present\n- Led a team.', label: 'Work Experience', evidence: null },
      { text: 'Education\nExample University', label: 'Education', evidence: null },
      { text: 'Skills\nTypeScript, SQL', label: 'Skills', evidence: null },
    ]);
    expect(result.map(block => block.text).join('\n\n').replace(/\s+/g, ' ').trim())
      .toBe(text.replace(/\s+/g, ' ').trim());
  });
  it('detects experiences after summary without a section heading across generated blocks', () => {
    const blocks = [
      { text: 'SUMMARY\nExperienced engineer.', evidence },
      { text: 'Acme — Engineer | 2020–2022\n- Built a queue.', evidence },
      { text: 'Beta — Lead | 2022–2024\n- Led a team.', evidence },
      { text: 'EDUCATION\nExample University | 2012–2017', evidence },
    ];
    expect(splitTailoredBlocks(blocks)).toEqual([
      { ...blocks[0], label: 'Summary' },
      { ...blocks[1], label: 'Work Experience' },
      { ...blocks[2], label: 'Work Experience' },
      { ...blocks[3], label: 'Education' },
    ]);
  });


  it('tracks sections across input blocks and preserves evidence for each unsplit block', () => {
    const blocks = [
      { text: '# Alex Example', evidence },
      { text: '## Experience\n### Acme — Engineer\nBuilt a queue.', evidence },
      { text: '### Beta — Lead\nLed a team.', evidence },
      { text: 'Additional details about the role.', evidence },
      { text: '## Education\nExample University', evidence },
    ];
    expect(splitTailoredBlocks(blocks)).toEqual([
      { ...blocks[0], label: 'Title' },
      { ...blocks[1], label: 'Work Experience' },
      { ...blocks[2], label: 'Work Experience' },
      { ...blocks[3], label: 'Work Experience' },
      { ...blocks[4], label: 'Education' },
    ]);
  });

  it('splits markdown role headings in experience without splitting their bullets', () => {
    const text = '## Professional Experience\n### Acme — Engineer\n- Built a queue.\n### Beta — Lead\n- Led a team.';
    expect(splitTailoredBlocks([{ text, evidence }])).toEqual([
      { text: '## Professional Experience\n### Acme — Engineer\n- Built a queue.', evidence: null, label: 'Work Experience' },
      { text: '### Beta — Lead\n- Led a team.', evidence: null, label: 'Work Experience' },
    ]);
  });

  it('keeps unfamiliar sections and labels their continuation without inventing sections', () => {
    const blocks = [
      { text: 'Alex Example\n\n## Community Involvement\nMentored students.\n\nPUBLIC SPEAKING\nSpoke at a meetup.', evidence },
      { text: 'Presented a workshop.', evidence },
    ];
    expect(splitTailoredBlocks(blocks)).toEqual([
      { text: 'Alex Example', evidence: null, label: 'Title' },
      { text: '## Community Involvement\nMentored students.', evidence: null, label: 'Community Involvement' },
      { text: 'PUBLIC SPEAKING\nSpoke at a meetup.', evidence: null, label: 'PUBLIC SPEAKING' },
      { ...blocks[1], label: 'PUBLIC SPEAKING' },
    ]);
  });

  it('leaves unstructured text and its evidence intact', () => {
    const block = { text: 'Experienced engineer working across teams.\nBuilt reliable systems for customers.', evidence };
    expect(splitTailoredBlocks([block])).toEqual([{ ...block, label: 'Title' }]);
  });

  it('keeps a hidden legacy block hidden when splitting it into sections', () => {
    const result = splitTailoredBlocks([{ text: '## Summary\nBuilt services.\n\n## Skills\n- Go', evidence: null, hidden: true }]);
    expect(result.length).toBeGreaterThan(1);
    expect(result.every(block => block.hidden === true)).toBe(true);
  });

  it('allows 50 chunks, but falls back to original blocks and evidence beyond the limit', () => {
    const experience = (count: number) => `Experience\n${Array.from({ length: count }, (_, index) =>
      `Company ${index} — Engineer | 2020–2022\nBuilt feature ${index}.`).join('\n')}`;
    const withinLimit = { text: experience(50), evidence };
    const result = splitTailoredBlocks([withinLimit]);
    expect(result).toHaveLength(50);
    expect(result.every(block => block.evidence === null)).toBe(true);
    expect(result.map(block => block.text).join('\n\n').replace(/\s+/g, ' ').trim())
      .toBe(withinLimit.text.replace(/\s+/g, ' ').trim());

    const overLimit = { text: experience(51), evidence };
    expect(splitTailoredBlocks([overLimit])).toEqual([{ ...overLimit, label: 'Work Experience' }]);
  });
});
