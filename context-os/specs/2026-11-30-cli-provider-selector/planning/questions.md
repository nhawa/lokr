# Requirements — CLI provider selector

1. I'm assuming the selector should be visible now, while **Codex** is the only selectable/available provider; is that correct?
   _Default: Show Codex as selected and other providers only after their secure adapters are implemented._

2. I'm assuming users may choose a provider from a controlled allowlist, not enter an arbitrary executable path or shell command; is that correct?
   _Default: Server-owned provider IDs and host environment configuration only._

3. I'm assuming provider selection should be stored only in this browser's local Settings state until user authentication and secure server-side account storage exist; is that correct?
   _Default: Persist a harmless provider preference locally; credentials remain entirely host-side._

4. I'm assuming the existing local-only, read-only, fixed-action safeguards must apply identically to every future provider; is that correct?
   _Default: Providers must implement the same status and fixed-action contract; unsupported providers are unavailable._

5. I'm assuming the current Codex card and Settings styling should be reused, with a provider select control and provider-neutral wording; is that correct?
   _Default: Reuse existing card, Select, status, alert, and button patterns._

6. Do you want any additional provider included as a disabled “coming soon” option now?
   _Default: No; list only supported providers to avoid implying unavailable integrations._

7. Do you have any new visual assets or mockups for the provider selector?
   _Default: Use the supplied screenshot as layout reference and existing monochrome Lokr UI; no new assets._
