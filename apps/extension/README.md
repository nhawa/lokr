# Lokr Browser Extension

Chrome Manifest V3 companion for Lokr. It captures a job detail page, lets you
review and edit the extracted fields, and saves the job to a configured Lokr
instance. Job management, AI analysis, and CV matching stay in Lokr Web.

## Build and install

```bash
pnpm --filter @lokr/extension build   # emits apps/extension/dist/
pnpm --filter @lokr/extension test    # Vitest extractor tests
pnpm --filter @lokr/extension typecheck
```

Open `chrome://extensions`, enable Developer mode, and choose **Load unpacked**
on `apps/extension/dist`.

## Connect

Open the extension, enter the Lokr instance URL (HTTPS; HTTP only for
`127.0.0.1`/`localhost`), and choose **Connect to Lokr**. The extension opens
`/extension/connect` in a tab; after you authorize, the code is exchanged for
short-lived access and rotating refresh tokens. Tokens are stored only in
`chrome.storage.local` — never in page storage, and the password is never
sent to the extension. Switching instances should clear the connection first;
`Disconnect` revokes the refresh token family.

## Permissions

`activeTab`, `scripting`, `storage`, and `tabs` only. Host permissions are
limited to LinkedIn, JobStreet, Indeed, and Glints; generic company pages use
`activeTab` injection on user gesture. The shipped manifest has no wildcard
host permission — `ponytail:` do not add `*://*/*`; add a platform host only
when its extractor fixture passes.

## Supported extraction

JSON-LD `JobPosting` first, then platform adapters (LinkedIn, JobStreet,
Indeed, Glints), then generic DOM fallback. A platform is only listed as
supported when its synthetic fixture test passes. Extraction never bypasses
login walls, CAPTCHAs, or anti-bot controls, and never scrapes search results.
