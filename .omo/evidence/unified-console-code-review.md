# Unified console code review (read-only)

Scope: `src/main/frame-console.ts`, console wiring in `src/main/main.ts`, `src/preload/preload.cts`, `src/renderer/types.ts`, `src/renderer/components/ConsolePanel.tsx`, `App.tsx`/`TopBar.tsx` console bits, `src/main/verify-console.ts`, `src/tests/frame-console.test.ts`.
Out of scope (not reviewed): product rename / `userData` path change, other files in the working tree.

## Evidence checked this session
- `pnpm typecheck` -> exit 0.
- `node --test src/tests/frame-console.test.ts` -> 4/4 pass.
- `/tmp/pane-console-verified.png` exists (19 KB, 14:16) and shows the panel with `4. Galaxy Z Fold8 · 접힘` error and `5. Galaxy Z Fold8 · 펼침` warning rows, frame/level filters, clear and DevTools buttons.
- Desktop run (`pnpm test:desktop`) was NOT re-run by the reviewer; the claim that it passed comes from the requester. The assertions in `verify-console.ts` and the tail of `verifyDesktop` do cover the claimed paths (closed badge count, folded/open intersected filtering, DevTools targeting, clear, dock not covered in both modes).

## Skill-perspective check
`remove-ai-slops` / `programming` skill files were not loadable in this session (no skill entries for them); their criteria from the brief were applied manually. No tautological, deletion-only, or constant-mirroring tests. Unit tests assert behavior (batching, purge identity, retention cap, id non-reuse). `isConsoleEntry` in the renderer validates the snapshot IPC reply, which is a process boundary, so that's acceptable.

## Functional risk analysis

### Stale target (DevTools)
Safe. `console-inspect` resolves entry id -> the `WebContents` that produced it (identity, not paneId/index), then requires `!isDestroyed() && !isCrashed()` and membership in `active` (main.ts `console-inspect` handler). Entries are purged on `closePane` and on `destroyed`, so an id can never retarget to a replacement view. Unit test `purging one contents instance cannot retarget...` covers this.

### Replaced profile (sessions mode)
Safe. The `profile` action builds the replacement with the same `paneId`, then `closePane(p)` purges the old contents' entries. The previous profile's logs disappear (intentional, otherwise they'd be attributed to the new profile). The panel's frame filter keeps matching the replacement because it's keyed by `paneId`. `rebuild()` on mode switch closes every pane, which purges everything; selections keep their ids.

### Filter state
Safe. The frame filter stores `{id,label}` and keeps itself as an option when its frame has no entries, so the select never silently snaps to "all". The level filter is an intersection with the frame filter, verified on desktop (folded error only / open frame -> 0 rows).

## Findings

### CRITICAL
None.

### HIGH
None.

### MEDIUM
1. Full-snapshot IPC under log spam (`frame-console.ts` `schedule`/`publish`). Every 100 ms batch sends the entire retained list (up to 300 x 2 KB, about 600 KB) to the shell, and the renderer re-filters and re-renders every row. A page that logs in a tight loop keeps the shell doing about 6 MB/s of structured clone plus a full list re-render. It's bounded, so this isn't a correctness bug. Worth a follow-up: send deltas, or skip publish when nothing changed visibly.
2. Labels are frozen at emission (main.ts `console-message` handler, `${index + 1}. ...`). After a reorder, a device removal, or a fold/rotate change, older rows keep the old index and posture. Because `frames` is built with `new Map(entries.map(...))` (ConsolePanel.tsx), the frame dropdown shows the label of the *last* entry for that pane, so one frame can show a different name in the dropdown than in its older rows. The unit test intentionally pins "label at emission", so this is a design choice. It can mislead users after a reorder, though, because "3." may no longer be the third frame.

### LOW
1. `level` state is an untyped `string` (ConsolePanel.tsx `useState('all')`). It could be `'all' | ConsoleEntry['level']`. Cosmetic.
2. `verify-console.ts` `until` polls every 25 ms (up to 2.5 s). It's bounded and matches the existing `waitUntil` pattern in `verifyDesktop`, but it's still polling rather than awaiting an event. This is desktop QA only.
3. The error badge counts only retained entries (300 cap). Once more than 300 lines arrive, old errors silently stop being counted. That's acceptable, but nothing tells the user that history was truncated.

## Verdict
- codeQualityStatus: WATCH
- recommendation: APPROVE
- blockers: none
