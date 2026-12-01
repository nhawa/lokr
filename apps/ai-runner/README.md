# AI Runner CLI PoC

The runner does not execute AI tasks. It returns `UNSUPPORTED` for every valid IPC task request and has no listener, provider authentication, prompt execution, or credential handling.

`pnpm --filter @lokr/ai-runner verify-poc` is a disabled-by-default, local verification harness. It only resolves a configured executable and invokes its fixed `--version` argv to compare the exact output with a pinned expected version. It does not pass prompts, task input, resume text, job descriptions, credentials, or the configured structured-mode flag to a CLI.

## Opt-in verification

Set all values locally, after confirming the CLI is official, its version is approved, its terms permit the intended use, and its documented structured mode can be used with enforceable no-tools/no-write restrictions:

```sh
export LOKR_AI_RUNNER_POC=1
export LOKR_AI_RUNNER_POC_EXECUTABLE=/absolute/path/to/official-cli
export LOKR_AI_RUNNER_POC_VERSION='official-cli 1.2.3'
export LOKR_AI_RUNNER_POC_STRUCTURED_MODE_FLAG=--json
pnpm --filter @lokr/ai-runner verify-poc
```

The structured-mode value is recorded only after validating that it is a single long option. It is not executed. The harness does not establish provider support. Task execution remains unsupported until a separate security-reviewed adapter, isolated deployment, authenticated IPC, no-tools controls, and structured-output tests are accepted.

Do not set credentials in these variables or pass them to the runner.
