# Requirements — Codex CLI local runner

1. I'm assuming this runner is only for the local Lokr owner and must reject requests from other users or remote hosts; is that correct?
   _Default: Bind Next.js to loopback and use the existing local-owner boundary._

2. I'm assuming the first increment should expose CLI availability/authentication status and a **single constrained action**, rather than arbitrary shell access; is that correct?
   _Default: Provide a read-only `codex exec --json` task scoped to the workspace, with a fixed allowlist of actions._

3. I'm assuming Codex must not edit the Lokr source tree or execute arbitrary commands through the browser; is that correct?
   _Default: Run in a dedicated work directory with read-only sandbox settings where supported, a timeout, output limits, and no user-controlled CLI flags._

4. I'm assuming the CLI authentication is completed manually on the host before the web app is started; is that correct?
   _Default: The UI reports “not connected” and shows setup guidance; it never initiates or parses an interactive CLI login flow._

5. I'm assuming no Codex credentials, `auth.json`, raw JSONL trace, or full prompts should be persisted in the browser, database, or application logs; is that correct?
   _Default: Return only a sanitized status and bounded final response to the browser._

6. I'm assuming the existing Settings view and its stated “CLI runner” boundary should be reused rather than creating a new settings area; is that correct?
   _Default: Extend the existing Settings → CLI runner panel and use the project’s existing Next.js API route conventions._

7. Do you have visual assets, mockups, or brand requirements for the connected/disconnected/error states?
   _Default: No new assets; follow the existing monochrome Lokr Settings-card UI._
