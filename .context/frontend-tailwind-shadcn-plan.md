# Frontend Modernization Plan

## Current state
- Next.js 16 + React 19 app in `apps/web`.
- Tailwind CSS v4 and `@tailwindcss/postcss` are already installed, but the UI is currently rendered mainly by one large client component: `apps/web/src/components/workspace.tsx`.
- Styling is mostly bespoke global CSS in `src/app/globals.css` plus `src/styles/kit.css`; reusable controls such as `Action`, panels, selects, dialogs, and tabs are custom.
- shadcn/ui is not installed or configured.

## Scope
Modernize the existing workspace without changing its data flows, routes, or server/API behavior.

## Implementation steps
1. **Configure Tailwind v4 and shadcn/ui**
   - Verify/create the Tailwind PostCSS entry point and replace the global CSS imports with Tailwind layers/utilities.
   - Add `components.json`, alias configuration, `cn` utility, CSS-variable theme tokens, and required shadcn dependencies.
   - Preserve the existing neutral visual language initially, mapping existing color/radius/spacing tokens into shadcn semantic variables.

2. **Create reusable UI primitives**
   - Add shadcn components needed by the workspace: `Button`, `Card`, `Input`, `Textarea`, `Select`, `Dialog`, `Tabs`, `Badge`, `Checkbox`, `Sheet`, `Skeleton`, and `Separator`.
   - Add small local composition components only where product-specific behavior remains (for example application status badges and dashboard metric cards).

3. **Migrate the application shell and shared controls**
   - Convert sidebar/mobile navigation, page headings, action buttons, forms, modal/sheet behavior, tabs, badges, empty/loading states, and common panels to Tailwind + shadcn components.
   - Remove equivalent legacy custom CSS only after each corresponding UI path is migrated.

4. **Migrate workspace views incrementally**
   - Refactor dashboard, applications/jobs, CV editor/preview, settings, and job-application flow sections out of the monolithic `workspace.tsx` into focused view components.
   - Preserve existing accessibility labels, keyboard behavior, responsive layouts, and functional interactions.

5. **Validate**
   - Run lint, typecheck, unit tests, and build.
   - Check desktop and mobile layouts and key interactions (dialogs, navigation, forms, tabs, selects, and uploads).

## Deliverables
- Tailwind v4 + shadcn/ui configuration
- Reusable components under `apps/web/src/components/ui`
- Componentized workspace UI styled with Tailwind utilities
- Reduced global CSS limited to base tokens and truly global rules
- No intentional behavior/API changes

## Notes / decisions requested
- The initial migration will retain the existing clean, neutral product aesthetic while improving consistency and maintainability.
- A full visual rebrand can be a follow-up after the component migration; it is not included unless requested.
