import { describe, expect, it } from 'vitest';

import { createLocalCliTemplate } from './local-cli-template';

const manifest = {
  jobId: 'cve_12345678',
  nonce: 'a'.repeat(43),
  expiresAt: '2026-01-01T00:15:00.000Z',
  source: {
    resumeId: 'resume_12345678',
    resumeVersionId: 'version_12345678',
    revision: 'rev_12345678',
    textHash: `sha256:${'a'.repeat(64)}`,
  },
} as const;

describe('createLocalCliTemplate', () => {
  it('provides a fixed Codex command disclosure without secrets, paths, CV text, or shell interpolation', () => {
    const template = createLocalCliTemplate(manifest);

    expect(template).toMatchObject({
      provider: 'codex',
      cli: 'codex',
      command: 'codex exec --json --sandbox read-only --skip-git-repo-check',
    });
    expect(template.command).not.toContain('sh -c');
    expect(template.command).not.toContain('$');
    expect(template.instructions).toContain('Pinned provider: codex');
    expect(template.instructions).toContain(manifest.jobId);
    expect(template.instructions).not.toContain('sk-');
    expect(template.instructions).not.toContain('/private/');
  });
});
