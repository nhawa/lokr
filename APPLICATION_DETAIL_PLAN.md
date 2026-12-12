# Application detail — simplified tracking view

## Context
Redesign Lokr's application detail using the current page and the supplied Career Ops detail as references. Keep Career Ops' visual hierarchy and expandable detail, without importing its additional information. Lokr already has persisted tracking, a shared CV preview and evidence-backed fit; the redesign changes how these are presented, not their data contracts.

## Wireframe — default view

Desktop and mobile, same content order. Sample data only; Lokr navigation is not shown. `›` indicates a closed disclosure.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 945 525" fill="none" role="img" aria-label="Tracking-first application detail on desktop and mobile">
  <g fill="var(--fg)" font-family="system-ui" font-size="14">
    <text x="18" y="22" font-weight="600">DESKTOP</text><text x="654" y="22" font-weight="600">MOBILE</text>
    <text x="35" y="66">← Back to applications</text><text x="670" y="66">← Back to applications</text>
    <text x="35" y="104" font-size="25" font-weight="650">Backend Engineer</text><text x="670" y="101" font-size="22" font-weight="650">Backend Engineer</text>
    <text x="35" y="127" fill="var(--muted)">Example Labs</text><text x="670" y="123" fill="var(--muted)">Example Labs</text>
    <text x="480" y="107">Preview CV</text><text x="683" y="154">Preview CV</text>
    <text x="455" y="134" fill="var(--muted)" font-size="12">Tailored CV · v2 · Reviewed</text>
    <text x="784" y="154" fill="var(--muted)" font-size="12">Tailored CV · v2</text>
    <text x="51" y="178" font-weight="600">Tracking</text><text x="680" y="203" font-weight="600">Tracking</text>
    <text x="51" y="205">Screening</text><text x="680" y="227">Screening</text>
    <text x="51" y="235" font-weight="600">Follow up with recruiter</text><text x="680" y="254" font-weight="600">Follow up with recruiter</text>
    <text x="51" y="257" fill="var(--muted)">Due Jan 5 · 9:00 AM</text><text x="680" y="274" fill="var(--muted)">Due Jan 5 · 9:00 AM</text>
    <text x="63" y="291" font-weight="600">Edit tracking</text><text x="692" y="303" font-weight="600">Edit tracking</text>
    <text x="375" y="178" font-weight="600">CV Match</text><text x="680" y="348" font-weight="600">CV Match</text>
    <text x="375" y="218" font-size="30">4.0/5</text><text x="867" y="348" font-weight="600">4.0/5</text>
    <text x="375" y="242" fill="var(--muted)">Heuristic · Source CV v2</text><text x="680" y="369" fill="var(--muted)">Heuristic · Source CV v2</text>
    <text x="375" y="285">› Match evidence</text><text x="680" y="395">› Match evidence</text>
    <text x="51" y="346">› Role summary</text><text x="680" y="430">› Role summary</text>
    <text x="51" y="397">› History (3)</text><text x="680" y="480">› History (3)</text>
  </g>
  <g stroke="var(--border)">
    <rect x="18" y="38" width="600" height="403" rx="10"/><rect x="654" y="38" width="275" height="476" rx="10"/>
    <rect x="467" y="86" width="112" height="32" rx="6"/><rect x="670" y="134" width="105" height="30" rx="6"/>
    <rect x="35" y="151" width="308" height="158" rx="8"/><rect x="359" y="151" width="242" height="158" rx="8"/>
    <rect x="666" y="178" width="251" height="138" rx="8"/><rect x="666" y="326" width="251" height="80" rx="8"/>
    <rect x="51" y="272" width="113" height="29" rx="6" stroke="var(--accent)"/><rect x="680" y="284" width="113" height="27" rx="6" stroke="var(--accent)"/>
    <rect x="35" y="321" width="566" height="41" rx="8"/><rect x="35" y="372" width="566" height="41" rx="8"/>
    <rect x="666" y="413" width="251" height="34" rx="8"/><rect x="666" y="457" width="251" height="37" rx="8"/>
  </g>
</svg>
```

### Wireframe — Tracking in edit mode

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 465 366" fill="none" role="img" aria-label="Tracking edit mode, with quick choices and explicit Save and Cancel">
  <g stroke="var(--border)">
    <rect x="5" y="5" width="455" height="355" rx="10"/><rect x="22" y="68" width="420" height="31" rx="5"/><rect x="22" y="125" width="420" height="31" rx="5"/><rect x="22" y="205" width="420" height="31" rx="5"/><rect x="22" y="279" width="420" height="32" rx="5"/>
    <rect x="22" y="321" width="112" height="29" rx="5" stroke="var(--accent)"/><rect x="144" y="321" width="67" height="29" rx="5"/>
  </g>
  <g fill="var(--fg)" font-family="system-ui" font-size="14">
    <text x="22" y="32" font-weight="600">Tracking</text><text x="22" y="61">Application status</text><text x="34" y="89">Screening</text><text x="418" y="89">⌄</text>
    <text x="22" y="120">Next action</text><text x="34" y="146">Follow up with recruiter</text><text x="22" y="176" fill="var(--muted)" font-size="12">[Follow up with recruiter]  [Prepare for interview]  …</text>
    <text x="22" y="200">Due date and time (optional)</text><text x="34" y="226">Jan 5, 9:00 AM</text><text x="22" y="254" fill="var(--muted)" font-size="12">[Tomorrow]  [In 3 days]  [In 1 week]  [No due date]</text>
    <text x="22" y="274">Add note</text><text x="33" y="340" font-weight="600">Save changes</text><text x="156" y="340">Cancel</text>
  </g>
</svg>
```

The edit sketch abbreviates the shortcut row; render all existing choices as wrapping buttons, not an ellipsis control.

## Approach

1. **Prioritize tracking without adding navigation.** In `apps/web/src/components/applications-workspace.tsx`, change only the existing persisted detail branch of `ApplicationsWorkspace`. Keep the existing loading/error heading and retry, and preserve the list, creation, and sample routes. In loaded detail, use `Back to applications` above the single H1 (`detail.job.title`), with `detail.job.company` underneath. Align `Preview CV` and its compact metadata (label, version, tailored review state when present) to the right on desktop and wrap below the title on mobile. Reuse `previewCv`, the shadcn `Dialog`, and `CvPreview` unchanged; keep the tailored/source interview-preparation explanation inside the tailored preview dialog. Use shadcn `Card`, `Button`, and `Badge` for the detail surface. Place Tracking then CV Match in a 3:2 grid at `lg` and above (`minmax(0,3fr)` / `minmax(0,2fr)`, align start); single column below. Put Role summary and History as separate full-width rows under the grid. DOM and tab order follow the mobile order; use wrapping for long titles, filenames and user text.

2. **Make editing obvious but opt-in.** Tracking shows the persisted status once as a badge, the saved next action or `No next action set.`, and, when an action exists, its localized due time (`<time dateTime>` using `toLocaleString()`) or `No due date`. `Edit tracking` opens the existing form inline in the same card, replaces the button while open, and focuses the native `Application status` select. Field order: status, Next action with existing quick choices, due date with existing quick choices, Add note (three rows), then `Save changes` and `Cancel`. Keep manual inputs, their labels/limits, the current shortcut text and local 09:00 behavior, and `Clear next action` for an existing saved action. Replace the repeated render-time date computation inside the due-button map with plain action buttons; the filled input communicates the selected date. Keep one explicit PATCH using existing `save` semantics and existing disabled-when-unchanged guard. Disable the form fieldset while submitting. On PATCH failure keep the form open with all draft values and the existing error; on success clear the note, close the edit form, refetch detail using existing `load()` and return focus to `Edit tracking` after the loaded view renders. `Cancel` performs no mutation: restore status/action/due from the loaded `Detail`, clear draft note/error, close, and return focus to `Edit tracking`. Reuse a detail-only boolean and refs for those focus transitions; do not duplicate save logic or create an endpoint.

3. **Put evidence behind one disclosure.** Refactor `ApplicationMatchSummary` into the compact CV Match card. Keep `matchResultSchema.safeParse`, the stored `/5` conversion, `Score unavailable` for null score with valid evidence, and the source CV version/provenance (including when a tailored CV is attached). Show the heuristic and not-ATS/not-hiring-prediction disclaimer in the card. If a valid match exists, show native closed `Match evidence` `<details>` under the score. Inside, preserve the four existing `MatchGroup` categories, all criteria, evidence quotes, and per-category empty text. Missing/invalid match: keep the existing no-result copy and job-details link; render no score or evidence disclosure. Do not infer an apply cutoff, confidence, recommendation, or run AI.

4. **Separate the reference content.** Move `Role summary` markup out of `ApplicationMatchSummary`; render it closed by default below the grid using the existing saved `job.description` as plain, whitespace-preserving text (`No job description was saved.` for empty). Move the existing History list into a second closed native `<details>` labeled `History (N)` where N is `detail.events.length`; preserve event order, content, timestamps and `No history yet.`. Keep both keyboard-operable with visible focus and a disclosure indicator. Do not add Career Ops' compensation, culture, keywords, raw machine output, or interview panels.

## Verification

- From the repository root with existing pnpm dependencies, Chrome installed, and TCP 4173 free, run `pnpm --filter @lokr/web exec playwright test tests/applications.spec.ts && pnpm --filter @lokr/web typecheck` in that order. Playwright builds and starts the server. Use the synthetic authenticated route fixtures in `applications.spec.ts`; no real credentials, database, or provider is needed.
- Adapt the existing verdict test: initial `2.5/5` is visible, while `Ledger reconciliation`, saved description, and event contents remain hidden until opened. Open each disclosure by keyboard and verify the existing details; test closed state on reload. Keep the null-score and missing-match cases, with the latter retaining the job-details link and an independently openable Role summary. Use one synthetic event to verify `History (1)` and its contents. Capture default detail at 1440×900 and 390×844, and edit mode at 390×844 via `testInfo.outputPath`; assert Tracking appears above CV Match on mobile and no horizontal overflow. Inspect screenshots before reporting.
- Adapt the create/update/reload test to open `Edit tracking`, verify status-select focus, then save Interview with a note and open History to see both after reload. Mock one PATCH failure before success and check that draft values survive. Adapt the follow-up test to open the editor before using shortcuts, assert `Tomorrow` fills local 09:00, assert the saved summary, test cancel restores saved values with no PATCH, and clear with the existing `nextAction: null` payload. Preserve both source and tailored CV preview tests, including keyboard dismissal.
