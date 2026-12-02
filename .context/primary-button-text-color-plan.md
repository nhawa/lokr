# Plan: Correct Button Foreground Cascade

## Context

The primary label/icon is black on a dark button because the unlayered control reset in `apps/web/src/styles/kit.css` overrides Tailwind’s layered utilities. The fix is to move the reset into Tailwind’s base layer, allowing the existing `Button` utility classes to win normally.

---

## Phase 1: Correct the Form-Control Cascade

**Why:** Tailwind foreground utilities must override inherited control defaults for Button variants and `asChild` anchors without altering native control defaults.

**Modify** → `apps/web/src/styles/kit.css`
- Move the existing `button, input, select, textarea` font/color reset into `@layer base`, retaining its current declarations.

---

## Phase 2: Add Regression Coverage Against the Real Workspace

**Why:** A public fixture route is not appropriate. Existing workspace controls provide a production-representative surface and run under the configured Playwright server at `127.0.0.1:4173`.

**Modify** → `apps/web/tests/workspace.spec.ts`
- At the existing CV view, assert the primary `Upload CV` action has computed `color: rgb(255, 255, 255)` and that its SVG inherits the same `currentColor` value.
- Assert representative secondary/ghost actions retain `rgb(10, 10, 10)` (the existing neutral foreground), and a native text input/select retains that same inherited foreground.
- Include an existing `Button asChild` action in the assertions and compare its computed foreground to its intended variant color.

---

## Phase 3: Verify

**Verification**
1. Run `pnpm --filter @lokr/web typecheck`.
2. Run `pnpm --filter @lokr/web exec playwright test tests/workspace.spec.ts` using the configured Playwright production server (`127.0.0.1:4173`).
3. The affected workspace assertion, rather than a separate dev-server-only check, is the reproducible visual regression gate.

## Critical Files

| File | Action |
|---|---|
| `apps/web/src/styles/kit.css` | Modify — correct reset layering |
| `apps/web/tests/workspace.spec.ts` | Modify — exact computed-color regression checks on real workspace controls |
| `apps/web/src/components/ui/button.tsx` | Reference — no code change expected |
