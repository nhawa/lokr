# Local setup

1. Install Codex CLI on the same host as Lokr and authenticate it manually:
   `codex login`
2. Create a dedicated empty working directory **outside** the Lokr repository.
3. Configure the Lokr process with:

```sh
LOKR_CODEX_WORKDIR=/absolute/path/to/lokr-codex-workdir
# Optional only when `codex` is not on PATH:
# LOKR_CODEX_BIN=/absolute/path/to/codex
```

The app checks `codex login status` and invokes a fixed `codex exec --json` command with `--sandbox read-only`. No credentials, raw CLI trace, arbitrary prompt, or CLI flags pass through the browser.
