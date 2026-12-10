import { describe, expect, it } from 'vitest';
import { preservesSourceStructure } from './source-structure';

const source = '**SUMMARY**\nSynthetic profile.\n\n**EXPERIENCE**\n### Engineer — Example\n- Built systems.\n\n**EDUCATION**\nExample University\n\n**SkillL**\n- TypeScript\n- SQL';
const blocks = (text: string) => [{ text }];

describe('preservesSourceStructure', () => {
  it('accepts preserved sections, aliases, role headings and skills bullets across blocks', () => {
    expect(preservesSourceStructure(source, [
      { text: '## Professional Summary\nSynthetic profile.' },
      { text: '## Work Experience\n### Engineer — Example\n- Built systems.' },
      { text: '## Education\nExample University' },
      { text: '## Technical Skills\n- TypeScript\n- SQL' },
    ])).toBe(true);
  });

  it('rejects reordered or omitted identifiable sections', () => {
    expect(preservesSourceStructure(source, blocks('SUMMARY\nProfile\n\nEDUCATION\nSchool\n\nEXPERIENCE\nWork\n\nSKILLS\n- SQL'))).toBe(false);
    expect(preservesSourceStructure(source, blocks('SUMMARY\nProfile\n\nEXPERIENCE\nWork\n\nSKILLS\n- SQL'))).toBe(false);
  });

  it('rejects flattened skills lists, including when skills is the only section', () => {
    expect(preservesSourceStructure(source, blocks('SUMMARY\nProfile\n\nEXPERIENCE\nWork\n\nEDUCATION\nSchool\n\nSKILLS\nTypeScript and SQL'))).toBe(false);
    expect(preservesSourceStructure('Skills\n1. SQL', blocks('Skills\nSQL'))).toBe(false);
  });
  it('rejects removing individual bullets from preserved sections', () => {
    expect(preservesSourceStructure(source, blocks('SUMMARY\nProfile\n\nEXPERIENCE\n- Work\n\nEDUCATION\nSchool\n\nSKILLS\n- TypeScript'))).toBe(false);
    expect(preservesSourceStructure(source, blocks('SUMMARY\nProfile\n\nEXPERIENCE\nWork\n\nEDUCATION\nSchool\n\nSKILLS\n- TypeScript\n- SQL'))).toBe(false);
  });

  it('allows extra skill bullets only when explicitly requested, without dropping existing bullets', () => {
    const complete = 'SUMMARY\nSynthetic profile.\n\nEXPERIENCE\n- Work\n\nEDUCATION\nSchool\n\nSKILLS\n- TypeScript\n- SQL\n- Go';
    expect(preservesSourceStructure(source, blocks(complete))).toBe(false);
    expect(preservesSourceStructure(source, blocks(complete), { allowAdditionalSkillBullets: true })).toBe(true);
    expect(preservesSourceStructure(source, blocks(complete.replace('- SQL\n- Go', '')), { allowAdditionalSkillBullets: true })).toBe(false);
    expect(preservesSourceStructure(source, blocks(complete.replace('- Work', '- Work\n- Extra work')), { allowAdditionalSkillBullets: true })).toBe(false);
  });


  it('preserves unfamiliar uppercase sections and does not treat role subheadings as sections', () => {
    const input = 'EXPERIENCE\n### SENIOR ENGINEER\n- Built systems.\n\nCOMMUNITY WORK\nMentored.\n\nEDUCATION\nSchool';
    expect(preservesSourceStructure(input, blocks('EXPERIENCE\n### LEAD ENGINEER\n- Built systems.\n\nCOMMUNITY WORK\nMentored.\n\nEDUCATION\nSchool'))).toBe(true);
    expect(preservesSourceStructure(input, blocks('EXPERIENCE\nWork\n\nEDUCATION\nSchool\n\nCOMMUNITY WORK\nMentored.'))).toBe(false);
  });

  it('does not impose section order on unstructured or ambiguous source text', () => {
    expect(preservesSourceStructure('Built systems for customers.\nWorked with a team.', blocks('An adapted paragraph.'))).toBe(true);
    expect(preservesSourceStructure('SUMMARY\nOne\n\nSUMMARY\nTwo\n\nEDUCATION\nSchool', blocks('EDUCATION\nSchool'))).toBe(true);
    expect(preservesSourceStructure('Skills\n- SQL', blocks('SQL'))).toBe(true);
  });
});
