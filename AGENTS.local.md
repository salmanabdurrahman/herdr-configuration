# Local Herdr workspace context

This is the live Herdr App home on macOS and a local Git repository for personal configuration. Herdr regenerates the neighboring `AGENTS.md` at startup; keep shared workspace guidance here. This file supplements that guide and is intended to be versioned with the configuration. Do not add account details, credentials, or live session data here.

## Start with the relevant reference

- **Herdr commands, layout schema, or mod APIs:** Read the generated [Herdr guide](AGENTS.md) and check the installed [Herdr declarations](herdr.d.ts) or [GPUI declarations](gpui-kit.d.ts) for the exact API. Prefer the installed contract over examples from a different version.
- **Layout selection, shortcuts, or expected behavior:** Read the [workspace README](README.md). Check the live layout before assuming it matches the JSON; remembered visibility, sizing, and theme selections may affect what is on screen.
- **Runtime or regression checks:** Follow the [verification checklist](VERIFICATION.md). Use a scratch app and scratch core for changes that need real interaction or fixture data.
- **Antigravity account workflows:** Read the [Antigravity Accounts guide](mods/agy-accounts/README.md). Usage Limits displays quota; it does not own login or account switching.

## Repository map

| Area | Where to start |
| --- | --- |
| Personal preferences and shortcuts | [settings.json](settings.json) and [keys.json](keys.json). Use layout-specific bindings when behavior should not change in other layouts. |
| Layout composition | [2code](layouts/2code.json) and [main-custom](layouts/main-custom.json). Read a block's mod and props before changing its renderer. |
| Personal appearance | [Light palette](themes/2code-light.json) and [dark palette](themes/2code-dark.json) are optional picker choices, not hardwired layout defaults. |
| Project workspace | [2code entry point](mods/2code/main.js) dispatches parts from layout and overlay props. Use `parts/` for views and their lifecycle, and `lib/` for helpers shared within the mod. |
| Git sidebar | [Better Changes](mods/better-changes/main.js) owns its sidebar and Git actions in `main-custom`. Do not infer its write behavior from the read-only `2code` Diff. |
| Account management | [Antigravity Accounts](mods/agy-accounts/main.js) owns account actions; its quota panel is separate from Usage. |
| Quota display | [Usage Limits](mods/usage-limits/main.js) owns refresh and presentation for direct accounts and 9router. Its renderers consume normalized readings rather than performing provider requests. |
| Recorded token history | [Insights](mods/harness-insights/main.js) is a separate palette tab for local Pi and AGY history. Keep its collector read-only and fixture-test changes to accounting; do not combine its totals with quota or billing. |

## Ownership and safe scope

- Personal layouts are [2code](layouts/2code.json) and [main-custom](layouts/main-custom.json). Edit a personal layout or clone a bundled component when its structure must change. Do not patch generated files or bundled mods, layouts, or icons in place.
- Herdr applies changes live. Do not switch the active layout, restart the app or core, close real terminals, or mutate live account state just to verify an edit. Use an isolated window and core for those checks.
- The repository uses a deny-by-default [.gitignore](.gitignore). Keep runtime state, caches, recovery drafts, sockets, generated declarations, and private machine-specific notes out of Git. Add only intentionally versioned paths; do not broaden the allowlist to make a commit easier.
- Keep Markdown and source comments in English. Document non-obvious contracts, units, side effects, and reasons for constraints. Keep user workflows in the README and test scenarios in the verification checklist rather than repeating them here.

## Layout and UI conventions

- **2code:** Projects and terminal navigation on the left, terminal/editor tabs in the workspace, Files and Usage in one right-hand stack. Files and Usage keep independent widths. The topbar gauge and status indicator should toggle the same Usage dock. Diff opens a separate dialog and must not toggle Files.
- **main-custom:** Reuses shipped workspace components, with Better Changes in the right panel. Usage uses a bottom-right popup when no compatible dock is present. Preserve that fallback even if a layout clone retains the dock command.
- **Theme:** Use Paper and Graphite as the baseline checks. Match semantic theme roles: `chrome` for navigation and status bars, `background` for work areas, `popover` for overlays, `raised` for controls, `hover` and `selected` for their states, and `accent` for focus. Keep palette overrides in theme files, not view builders.
- **Controls and panels:** Reuse native buttons, existing focus and scroll patterns, and the existing scrollable dialog frame where it fits. Keep dialog actions visible while the body scrolls. Preserve titlebar drag suppression around interactive controls. Do not unify unrelated panel hosts or introduce a new UI kit just to share styling.
- **Mod boundaries:** Keep JavaScript imports inside the owning mod. The installed loader has rejected direct relative imports into sibling mods. Prefer existing local helpers and shared behavior contracts over a new cross-mod runtime dependency.

## Behavior to preserve

### Projects, Files, Diff, and editor

- Resolve the repo from the focused terminal's live folder and machine, using the workspace fallback when an editor has focus. Do not borrow branch information from an unrelated pane or assume the saved project folder is still the active folder.
- Keep the `2code` Diff workflow read-only. It shares its bounded working-tree summary with the topbar badge. Preserve literal filenames, staged and unstaged accounting before the first commit, and reads that leave the index, `HEAD`, and working files untouched. Better Changes has separate Git actions; do not merge those into `2code` Diff.
- Unified and Split both wrap long lines, but only Unified accepts review notes. Keep selection and note text tied to the original diff line, not to visual wraps. Preserve responsive image previews and aspect ratio. Convert measured window sizes to logical units before using them in builder dimensions.
- Keep unsaved state and recovery tied to a specific editor tab or pane. Guarded close should not guess when identity is unknown, discard edits made during a save, or overwrite an external change silently. Project startup commands go only to the newly verified terminal.

### Usage and Antigravity Accounts

- Separate dock availability from effective visibility. An existing closed dock still has a trigger; a missing dock uses the popup. A hidden ancestor or inactive stack child must not start new refreshes. Keep the cached status display usable when Usage is closed.
- Keep the eligibility timer separate from the five-minute automatic refresh interval. Manual refresh has a shared 30-second cooldown and skips in-flight work. Router backoff after `401` or `429` does not pause direct accounts. Do not change these policies as part of a UI or docs edit.
- Keep account ownership, cache age, and display formatting separate. Usage must not show a prior AGY account's reading after a switch or use an unverified fallback after a failed AGY fetch. Use remaining quota for severity even in `used` mode: normal above 30%, yellow through 30%, red through 10%, with yellow applying only above 10%. Keep `Limit reached`, missing data, cached readings, and refresh state distinct. Do not round a partial reading to an endpoint.
- Use stubbed helpers and synthetic account data for quota work. Live per-connection 9router quota reads may refresh upstream credentials; do not call them as a smoke test. Keep the configured loopback-only access and do not expose Keychain values or dashboard cookies in logs, screenshots, or test fixtures.

## Verification and handoff

1. Check Git status, confirm the active layout if relevant, and inspect the closest shipped or personal implementation before editing.
2. Check affected mods with `rtk proxy herdr-app check <mod-directory>` and inspect `rtk git diff --check` for tracked changes. Review layout JSON and updated docs when behavior changes.
3. For runtime changes, use the isolation checklist, exercise the affected workflow with fixtures, and inspect both Herdr status and the scratch app log. Initial render checks do not cover deferred callbacks; command-bus checks do not prove physical keyboard or pointer routing.
4. State what changed, what passed, and what was not exercised. Keep unrelated dirty work intact. Do not stage, commit, or publish unless requested.
