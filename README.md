# Personal Herdr configuration

This repository tracks the personal files in the live Herdr App home (`~/.config/herdr-app`). It is not a copy of Herdr itself or a backup of live sessions. The configuration was checked with Herdr App 0.1.21 and herdr-core 0.1.23 on macOS; these are reference versions, not installer pins.

## What belongs in Git

| Category | Treatment |
| --- | --- |
| Personal preferences and shortcuts | Track `settings.json` and `keys.json`. Herdr can update untouched stock shortcuts on upgrade; review changes to the tracked copy. |
| Personal layouts, themes, and assets | Track `2code`, its preview and light/dark palettes, and `main-custom`. Keep assets referenced by tracked layouts or mods with their source. |
| Personal mods | Track source, manifests, schemas, `jsconfig.json`, helpers, assets, and license notices for `2code`, `better-changes`, `agy-accounts`, and `usage-limits`. The mod editor config is scaffolded once and then kept; it is not a regenerated declaration. |
| Regenerated guides and declarations | Exclude the app-generated root guide, `frame/`, and generated declarations (`gpui-kit.d.ts`, `herdr.d.ts`, and copies inside mods). They match the installed app or mod runtime. |
| Bundled layouts, mods, icons, and themes | Exclude vendor copies. Herdr restores its own layouts and mods; clone a bundled layout or mod before customizing it. Bundled themes are excluded as vendor defaults, not because every theme file is rewritten on every start. |
| Persisted app state | Exclude `layouts/.state/`, `view.json`, `shared.json`, `data/`, `seen.json`, `installed.json`, and window state. These store remembered appearance overrides, session selections, mod state, or app bookkeeping. Some preferences live only there and are not restored by this repository. |
| Transient or machine-local files | Exclude sockets, error files, caches, temporary credential files, update metadata, editor recovery, and tooling state. Do not add credentials or account data. Keep machine-specific notes outside the allowlist by default. |

## Layout and appearance

- `2code` owns its terminal font, size, and padding. `main-custom` inherits the global appearance settings. Choose `2code-light` or `2code-dark` in the theme picker to use the personal palettes; the picker remembers its selection per layout.
- For personal mods, use `chrome` for navigation and status bars, `background` for work areas, and `popover` for overlays. Use `raised` for controls, `hover` and `selected` for their states, and `accent` for focus. Keep palette values in theme files rather than in view builders.

## 2code project sidebar

- Expand a project to see its open terminal tabs. A split tab appears once, editor-only tabs stay in the top tab strip, and idle terminals remain listed.
- When a split pane is zoomed, its tab shows the same accent-colored zoom indicator as Herdr’s built-in tab bar. The indicator disappears when the split is restored.
- Select a row to open that exact tab. The sidebar uses the same names, program icons, and status indicators as the tab strip. Branch stays in the topbar and in the row tooltip for context.
- The `+` beside a project opens a shell tab in that project's active space (or its first open space). If the project has no open space, it opens one at the saved project folder on the same machine. The `+` beside **Projects** still adds a project.
- The top tab strip has a single **New Terminal** button, with no template dropdown. It still honors the project's optional terminal init script. Startup commands run only in the new shell identified by the `herdr-app` CLI; if the CLI cannot confirm the terminal, 2code does not send the commands. The `2code` UI does not create or remove worktrees; existing worktrees, branches, and template settings on disk are left intact.

## Keyboard controls

- In `2code`, `Cmd+Shift+E` or `Ctrl+Shift+J` focuses the project sidebar. Use the arrows to choose a project or terminal tab, then `Shift+F10` to open its menu. `Cmd+Shift+F10` opens the active tab’s menu from the workspace.
- When a `2code` tab, project, file, or Open In menu is open, use `↑` / `↓` to move, `Enter` to choose, and `Esc` to dismiss. In Better Changes, focus **Options** or **Commit options** and press `Enter`, `Space`, or `↓` to open the menu, then use the same menu keys. Choosing a commit mode does not commit.
- In **Usage Settings**, use `Tab` / `Shift+Tab` to move between controls, `Space` to toggle a checkbox, and `Esc` to close. Unavailable Usage actions, such as refresh during cooldown, are skipped by Tab.

## 2code file operations

- The topbar Diff button opens the large **Changes / History** dialog directly. **Files** remains an independent sidebar. Diff does not stage, discard, commit, or push changes; use the terminal for Git writes. Long diff lines wrap within the available width in both Unified and Split, without changing their line numbers. Image previews remain available. To add a local review note, select lines in **Unified**; Split is for viewing only. Review notes and preview caches are stored by Herdr, not in the inspected repository.
- Files, Diff, and the topbar use the focused terminal's working folder and machine. When an editor is focused, they use the first terminal with a live folder in that space, or the space's folder if no terminal is available. The topbar does not borrow a branch from another terminal.
- In a narrow Diff dialog, the file list moves above the preview. The toolbar wraps when needed, and Before/After images scale to the available preview area.
- Confirmation details and long errors can scroll independently of the action buttons. File deletion sends items to Trash or Recycle Bin. If that fails, permanent deletion is offered as a separate action.
- In `2code`, the tab close button, tab context menu, `Cmd+W`, and `Cmd+Shift+W` check for unsaved edits on the specific tab or pane. Close a dialog with `Esc` before using the close shortcuts. Other layouts keep Herdr's native shortcuts.
- Editor tabs use the tab and pane IDs returned by the local `herdr-app` CLI, which must be on the app's PATH. If the identity cannot be verified, the guarded close does not guess. For an editor left open from an earlier configuration, save any changes, close it through Herdr, and reopen the file to register it.
- Unsaved markers and recovery copies are separate for each editor tab, even when the same file is open in two spaces. Reopening a file offers a draft from a closed tab only when exactly one matching draft is available; drafts from live tabs or multiple abandoned drafts are not automatically offered. Save & Close leaves the editor open if new edits arrive during the write. Direct Herdr commands outside the `2code` controls do not show its unsaved dialog.

## Refresh and history

- In `2code`, Files cancels the old local folder watch when you switch contexts. File events and explicit refreshes arriving during a scan are picked up by a follow-up scan. Remote folders use polling rather than local folder watches. Diff reads the repository when opened or when switching between Changes and History.
- Better Changes shows **Load more** below the history groups when another page may be available, even if the current page has only local commits or a group is collapsed.
- Usage Limits hides old AGY readings as soon as it sees a different selected account. The quota helper does not independently identify which account produced a reading, so AGY shows only the latest successful fetch and does not fall back to an older reading when a refresh fails. Other providers keep their existing fallback behavior.

## Usage

- In `2code`, click the **Usage** gauge beside **Files** or the status-bar usage indicator to toggle the right panel. Files and Usage share one slot and remember their widths separately (defaults: 260 and 420 px). Drag the divider to resize. The Usage header aligns with the terminal tab bar and stays visible while the quota list scrolls. In expanded quota cards, the bar fills the available width and the update timestamp aligns with the reset column. Layouts without the dock still use the bottom-right popup.
- The gear opens **Usage Settings** in a centered, scrollable dialog. In `2code`, closing Settings with `Esc` or the back arrow returns to the open Usage panel. Direct account quota still uses the same providers and preferences.
- Direct accounts and **9router** show the latest available readings as soon as Usage opens. Both refresh missing or stale data while Usage and the window are visible, with a five-minute interval per source. With Usage closed, the status bar shows cached direct-account readings without fetching new data. The header refresh button covers both sources, with a shared 30-second manual cooldown; an in-flight request is not repeated.
- Both sources keep each successful reading’s timestamp and label fallback data as cached when a refresh fails. Antigravity does not reuse a failed reading’s cache because its helper cannot verify account ownership. For 9router, failed or skipped connections keep their own caches; removed connections disappear after a successful batch. HTTP `401` or `429` stops the batch and pauses 9router refreshes for five minutes, without pausing direct accounts. Custom OpenAI-compatible connections remain configured in 9router but are omitted from Herdr quota checks.
- Live refresh requires Python 3 and uses only `http://127.0.0.1:20128`, with no proxy or redirects. The helper checks for one loopback-only listener owned by the current user, checks dashboard health, and rechecks the listener before login. If a check fails, the previous cached reading stays visible. These checks guard against configuration mistakes; local HTTP does not authenticate the listener. The helper uses the macOS login Keychain item `herdr-9router-dashboard`, account `9router-local`. Password and session cookie stay in helper memory; only normalized quota results are cached in Herdr shared state. The dashboard quota endpoint can refresh upstream credentials. Closing Usage or switching the right panel to Files stops new automatic refreshes. Opening Settings does not request a refresh; a visible Usage panel keeps its normal schedule.

## Smoke testing

- For 9router, verify its listener is `127.0.0.1:20128` only. `/api/health` can be checked without login. To exercise login and verify connectivity without refreshing provider credentials, stop after listing active connections; the per-connection quota endpoint may refresh credentials. Use a local HTTP fixture for rate limits, partial batches, and cached fallback.
- With stubbed quota helpers, open Usage and verify both sources refresh when due. Press the header refresh button twice within 30 seconds, then simulate a 9router `429`: the cached reading should retain its timestamp, and direct accounts should still refresh after the manual cooldown. Switch to Files and advance the test clock; neither source should start a new request until Usage is visible again.

Use a disposable Git repo and a separate Herdr window. `HERDR_APP_HOME` selects the app’s config and control socket, but does not isolate the core by itself. Give both the app and `hc` a unique `HC_SESSION`, a scratch `HC_SOCKET`, and scratch XDG config, state, data, and runtime directories. Keep the scratch app home and fixture repo under the test `HOME` so mod file access sees both. Verify the scratch socket and empty core before opening a fixture space. Disable updates and telemetry, and leave account and quota mods unopened or hidden when testing without provider access.

- In `2code`, use the `+` beside an open project: expect one new terminal tab in that space and no popup. Try a saved project with no open space: expect one space and one terminal. Using `+` again should reuse that space. Confirm the top tab strip shows **New Terminal** without a template dropdown.
- Modify a tracked fixture file and add an untracked one. Confirm Files and the Diff dialog show both with the expected markers. Open Diff with Files visible and hidden, and confirm it does not toggle Files. Browse Changes and History, including a filename with brackets or glob characters, and confirm the index, working tree, and HEAD stay unchanged. For a long text diff, check that prose and a long token without spaces wrap in both modes. Add a review note to a wrapped line in Unified and confirm it retains the original line number and full text. For an image change, check that **Before / After** actually renders; cache files alone do not prove the preview works.
- At 100% and 150% zoom in Paper and Graphite, open Diff in a short, narrow window. Use a landscape image on one side and a portrait image on the other. With a note in the Review queue, verify both previews fit and the file list and toolbar remain usable, and a long Trash error can scroll without moving the confirmation actions. Switch between Files and Usage after resizing each and verify their widths are restored independently. Check that Usage docks on the right in `2code`, its Settings dialog opens centered without hiding the panel, and `main-custom` still opens the bottom-right popup. Use stubbed quota helpers when checking that hiding Usage stops new 9router refreshes.
- Start a terminal in a disposable space, change its working directory to a different fixture repository, then focus an editor in the same space. Files and Diff should use that terminal's live folder; the topbar must not borrow a branch from an unrelated pane. In Diff, click a changed row in **Split** and confirm no comment editor opens. Switch to **Unified**, add a note to a removed line, and check that the review queue contains that line. Starting a new selection after selecting a range must clear the previous draft.
- Open the fixture file, edit it, and request close. Cancel must leave the tab and disk unchanged. Save and close must write the new contents and close only that editor. Reopen to check that the old close request does not replay.
- With an unsaved editor open, change the fixture again from outside Herdr before confirming Save and Close. Check that the external edit stays on disk and the editor remains open with its unsaved changes. Close only the disposable tab directly and reopen the file: confirm the recovery banner appears without replacing the disk contents.
- Check both `herdr-app status` and the scratch app log. A callback error can appear in the log even when the status reports no errors.
- In `2code` and `main-custom`, split a tab and zoom and unzoom a pane in Paper and Graphite. The tab indicator should appear only while the pane is zoomed. In `2code`, request close on a zoomed editor with unsaved changes and cancel; the tab and file should remain unchanged. Request close again and save; only the editor tab should close, and the draft should be written to its file.
- In Paper and Graphite, open a `2code` menu by shortcut and check that `↑` from the first item wraps to the last, `Enter` activates only the highlighted item, and `Esc` dismisses the menu. In Usage Settings, check forward and reverse `Tab` order, visible focus, and a single toggle per `Space`. In Better Changes, open **Options** and **Commit options** from their triggers; check that navigation skips headings, `Esc` returns focus to the trigger, and changing commit mode leaves `HEAD` unchanged. Use a disposable repo for this check.
- Exercise `Cmd+W`, `Cmd+Shift+W`, and the tab menu in the scratch window. The app command bus can exercise mod commands without GUI automation, but does not verify keyboard routing or pointer clicks.

## Maintenance

- `.gitignore` is deny-by-default. When adding a personal mod, layout, theme, optional `programs.json`, or asset, review it and add only the required paths. Use `rtk git check-ignore -v -- <path>` to diagnose an omitted file.
- `main-custom` depends on bundled `sheet-side`, `sheet-tabs`, `sheet-pane`, and `files`; `2code` also uses bundled Herdr commands and dialogs. Install Herdr to supply bundled components rather than copying them into this repo.
- Keep the repository local unless the configuration and images have been reviewed for sharing. The app or mods may still need machine-local state and credentials that are deliberately not versioned.

[Official Herdr guide](https://herdr.dev/guide/) · [Git ignore rules](https://git-scm.com/docs/gitignore)
