import type { LocalImportManifestResponse } from './contract';

const provider = 'codex';
const cli = 'codex';
const pinnedCommand = 'codex exec --json --sandbox read-only --skip-git-repo-check';

export type LocalCliTemplate = Readonly<{
  provider: typeof provider;
  cli: typeof cli;
  command: string;
  instructions: string;
}>;

export function createLocalCliTemplate(manifest: LocalImportManifestResponse): LocalCliTemplate {
  const manifestJson = JSON.stringify(manifest, null, 2);

  return {
    provider,
    cli,
    command: pinnedCommand,
    instructions: [
      'Use only the official Codex CLI already authenticated on your local machine.',
      'This fixed template does not run a command, send credentials, or include CV text, paths, API keys, or login tokens.',
      'Save the manifest exactly as JSON, then provide it to your separately configured local workflow. Do not add shell flags, executable paths, prompts, or secrets.',
      `Pinned provider: ${provider}. Pinned CLI command: ${pinnedCommand}.`,
      'Your workflow must return one JSON object matching the Local CLI result field below. Paste that result into Lokr before the manifest expires.',
      '',
      'Manifest:',
      manifestJson,
      '',
      'Local CLI result shape:',
      JSON.stringify({
        jobId: manifest.jobId,
        nonce: manifest.nonce,
        source: {
          revision: manifest.source.revision,
          textHash: manifest.source.textHash,
        },
        output: {
          schemaVersion: 1,
          summary: 'Review the locally generated suggestions before using them.',
          suggestions: [{
            text: 'Suggested rewrite based only on verified CV content.',
            sourceText: 'Matching verified CV source text.',
            needsReview: true,
          }],
        },
        provenance: {
          provider,
          model: null,
          cliVersion: null,
        },
      }, null, 2),
    ].join('\n'),
  };
}
