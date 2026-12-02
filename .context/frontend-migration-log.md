# Frontend migration log

## 2026-03-10

- Added Radix UI dependencies scoped to `@lokr/web` for dialog, select, tabs, alert dialog, separator, and avatar primitives.
- Added local shadcn-style primitives: dialog, sheet, select, tabs, badge, skeleton, alert, and separator.
- Migrated workspace modal behavior to Radix Dialog and the mobile navigation to Radix Sheet. Dialog state remains route-driven, preserving Escape, overlay dismissal, focus restoration, and existing form behavior.
- Migrated the Jobs tabs to Radix Tabs and loading/error status presentation to Skeleton and Alert primitives.
- Native file, checkbox, radio, and HTML select controls remain unchanged to preserve their current behavior and test contract.
- No secrets, user documents, or private content were recorded in this log.
