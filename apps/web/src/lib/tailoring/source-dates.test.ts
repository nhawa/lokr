import { describe, expect, it } from 'vitest';
import { sourceExperienceHeader } from './source-dates';

describe('sourceExperienceHeader', () => {
  it('uses the exact source dates while preserving the heading and description', () => {
    const description = '\n- Built a queue.\n  Continued detail.\n';
    expect(sourceExperienceHeader(
      `## Work Experience\n\n### Acme — Engineer | 2025–2026\n${description}`,
      'Experience\nAcme — Engineer | Jul 2021 – Dec 2023\n- Built a queue.',
    )).toEqual({
      prefix: '## Work Experience\n\n### Acme — Engineer | Jul 2021 – Dec 2023\n',
      description,
      verified: true,
    });
  });

  it('matches the role as well as the company, including PDF-style source lines', () => {
    const source = 'Acme\nEngineer | 2018–2020\nBuilt tools.\nAcme\nSenior Engineer | Jan 2021 - Present\nLed a team.';
    expect(sourceExperienceHeader('Acme — Senior Engineer | 2000–2001\n- Led a team.', source)).toEqual({
      prefix: 'Acme — Senior Engineer | Jan 2021 - Present\n', description: '- Led a team.', verified: true,
    });
    expect(sourceExperienceHeader('Acme — Engineer | 2000–2001\nBuilt tools.', source)).toEqual({
      prefix: 'Acme — Engineer | 2018–2020\n', description: 'Built tools.', verified: true,
    });
  });
  it('matches separate bold role lines under a markdown company heading', () => {
    const source = '## Example Labs\n\n***Senior Engineer*** Jul 2021 – Jul 2026\n- Built systems.\n***Engineer*** May 2019 – Jul 2021\n- Maintained systems.\n## Other Company';
    expect(sourceExperienceHeader('Example Labs — Engineer | 2000–2001\n- Maintained systems.', source)).toMatchObject({
      prefix: 'Example Labs — Engineer | May 2019 – Jul 2021\n', verified: true,
    });
  });

  it('matches inline company and role with PDF-style separators and bold formatting', () => {
    const source = '**Example-Travel-Web Developer** Dec 2017 – May 2019\n- Built services.\n**Other Tours - Web Developer** Mar 2016 – Jul 2017';
    expect(sourceExperienceHeader('Example-Travel — Web Developer | 2000–2001\n- Built services.', source)).toMatchObject({
      prefix: 'Example-Travel — Web Developer | Dec 2017 – May 2019\n', verified: true,
    });
    expect(sourceExperienceHeader('Other Tours — Web Developer | 2000–2001', source)).toMatchObject({
      prefix: 'Other Tours — Web Developer | Mar 2016 – Jul 2017\n', verified: true,
    });
    expect(sourceExperienceHeader('Travel — Web Developer | 2000–2001', source)).toMatchObject({ verified: false });
    expect(sourceExperienceHeader('Example-Travel — Designer | 2000–2001', source)).toMatchObject({ verified: false });
  });

  it('does not choose between duplicate inline roles, even with the same dates', () => {
    for (const source of [
      '**Example-Web Developer** Dec 2017 – May 2019\n**Example-Web Developer** Jun 2020 – Jul 2021',
      '**Example-Web Developer** Dec 2017 – May 2019\n**Example-Web Developer** Dec 2017 – May 2019',
    ]) {
      expect(sourceExperienceHeader('Example — Web Developer | Dec 2017 – May 2019', source)).toMatchObject({ verified: false });
    }
  });


  it('preserves unknown and ambiguous draft headers as unverified', () => {
    const text = 'Professional Experience\nAcme — Engineer | 2024–Present\nOriginal description.';
    for (const source of [
      'Acme — Designer | 2020–2022',
      'Acme — Engineer | 2019–2021\nAcme — Engineer | 2022–2023',
      'Acme — Engineer | 2019–2021\nAcme — Engineer | 2019–2021',
    ]) {
      expect(sourceExperienceHeader(text, source)).toEqual({
        prefix: 'Professional Experience\nAcme — Engineer | 2024–Present\n',
        description: 'Original description.', verified: false,
      });
    }
  });

  it('preserves CRLF and trailing whitespace, and adds a newline to a header-only block', () => {
    expect(sourceExperienceHeader('Experience\r\nAcme - Engineer | 2020–2021  \r\n\r\nDetail\r\n',
      'Acme\nEngineer  03/2017 to 04/2019')).toEqual({
      prefix: 'Experience\r\nAcme - Engineer | 03/2017 to 04/2019  \r\n',
      description: '\r\nDetail\r\n', verified: true,
    });
    expect(sourceExperienceHeader('Acme — Engineer | 2020–2021', '')).toEqual({
      prefix: 'Acme — Engineer | 2020–2021\n', description: '', verified: false,
    });
  });

  it('does not interpret unrecognized text or a source without dates as verified', () => {
    expect(sourceExperienceHeader('Experience\nBuilt reliable systems.', 'Acme — Engineer | 2020–2021')).toBeNull();
    expect(sourceExperienceHeader('### Acme — Engineer\nBuilt reliable systems.', '')).toBeNull();
    expect(sourceExperienceHeader('Acme — Engineer | 2020–2021\nBuilt systems.', 'Acme\nEngineer\n2020–2021')).toEqual({
      prefix: 'Acme — Engineer | 2020–2021\n', description: 'Built systems.', verified: false,
    });
  });
});
