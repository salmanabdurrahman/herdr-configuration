# Personal Herdr configuration

This repository tracks the personal files in the live Herdr App home (`~/.config/herdr-app`). It is not a copy of Herdr itself or a backup of live sessions. The configuration was checked with Herdr App 0.1.21 and herdr-core 0.1.23 on macOS; these are reference versions, not installer pins.

## Quick start

1. Install [Herdr App](https://herdr.dev/guide/) with herdr-core. The layouts use bundled Herdr components; they are not vendored here.
2. Choose a layout in Settings → Look, or cycle layouts with `Ctrl+Shift+L`:
   - **2code**: project sidebar, terminal and editor tabs, Files and Usage dock, and a read-only Diff dialog.
   - **main-custom**: Herdr’s standard workspace with Better Changes and a status-bar Usage popup.
3. Keep `herdr-app` on the app’s PATH for `2code` features that verify the identity of a new terminal or editor tab.

- `2code` owns its terminal font, size, and padding. `main-custom` inherits the global appearance settings. Choose `2code-light` or `2code-dark` in the theme picker to use the personal palettes; the picker remembers its selection per layout.

## Daily workflows

### 2code project sidebar

- Expand a project to see its open terminal tabs. A split tab appears once, editor-only tabs stay in the top tab strip, and idle terminals remain listed.
- When a split pane is zoomed, its tab shows the same accent-colored zoom indicator as Herdr’s built-in tab bar. The indicator disappears when the split is restored.
- Select a row to open that exact tab. The sidebar uses the same names, program icons, and status indicators as the tab strip. Branch stays in the topbar and in the row tooltip for context.
- The `+` beside a project opens a shell tab in that project's active space (or its first open space). If the project has no open space, it opens one at the saved project folder on the same machine. The `+` beside **Projects** still adds a project.
- The top tab strip has a single **New Terminal** button, with no template dropdown. It still honors the project's optional terminal init script. Startup commands run only in the new shell identified by the `herdr-app` CLI; if the CLI cannot confirm the terminal, 2code does not send the commands. The `2code` UI does not create or remove worktrees; existing worktrees, branches, and template settings on disk are left intact.

### Keyboard controls

- In `2code`, `Cmd+Shift+E` or `Ctrl+Shift+J` focuses the project sidebar. Use the arrows to choose a project or terminal tab, then `Shift+F10` to open its menu. `Cmd+Shift+F10` opens the active tab’s menu from the workspace.
- When a `2code` tab, project, file, or Open In menu is open, use `↑` / `↓` to move, `Enter` to choose, and `Esc` to dismiss. In Better Changes, focus **Options** or **Commit options** and press `Enter`, `Space`, or `↓` to open the menu, then use the same menu keys. Choosing a commit mode does not commit.
- In **Usage Settings**, use `Tab` / `Shift+Tab` to move between controls, `Space` to toggle a checkbox, and `Esc` to close. Unavailable Usage actions, such as refresh during cooldown, are skipped by Tab.

### 2code file operations

- The topbar Diff button opens the large **Changes / History** dialog directly. **Files** remains an independent sidebar. Diff does not stage, discard, commit, or push changes; use the terminal for Git writes. The topbar badge sums the same bounded working-tree summary as the Changes list. Before the first commit, newly added files are counted against an empty baseline, including unstaged edits. Long diff lines wrap within the available width in both Unified and Split, without changing their line numbers. Image previews remain available. To add a local review note, select lines in **Unified**; Split is for viewing only. Review notes and preview caches are stored by Herdr, not in the inspected repository.
- Files, Diff, and the topbar use the focused terminal's working folder and machine. When an editor is focused, they use the first terminal with a live folder in that space, or the space's folder if no terminal is available. The topbar does not borrow a branch from another terminal.
- In a narrow Diff dialog, the file list moves above the preview. The toolbar wraps when needed, and Before/After images scale to the available preview area. Local image previews in editor tabs also fit the available pane without stretching or enlarging small images.
- New File, New Folder, and Rename use the same dialog frame as other file actions. Long paths are truncated with a tooltip, and long errors scroll without moving the action buttons. Finder and Branches scroll to the keyboard selection; Branches skips the current branch and branches checked out in another worktree.
- Confirmation details and long errors can scroll independently of the action buttons. File deletion sends items to Trash or Recycle Bin. If that fails, permanent deletion is offered as a separate action.
- In `2code`, the tab close button, tab context menu, `Cmd+W`, and `Cmd+Shift+W` check for unsaved edits on the specific tab or pane. Close a dialog with `Esc` before using the close shortcuts. Other layouts keep Herdr's native shortcuts.
- Editor tabs use the tab and pane IDs returned by the local `herdr-app` CLI, which must be on the app's PATH. If the identity cannot be verified, the guarded close does not guess. For an editor left open from an earlier configuration, save any changes, close it through Herdr, and reopen the file to register it.
- Unsaved markers and recovery copies are separate for each editor tab, even when the same file is open in two spaces. Reopening a file offers a draft from a closed tab only when exactly one matching draft is available; drafts from live tabs or multiple abandoned drafts are not automatically offered. Save & Close leaves the editor open if new edits arrive during the write. Direct Herdr commands outside the `2code` controls do not show its unsaved dialog.

### Refresh and history

- In `2code`, Files cancels the old local folder watch when you switch contexts. File events and explicit refreshes arriving during a scan are picked up by a follow-up scan. Remote folders use polling rather than local folder watches. Diff reads the repository when opened or when switching between Changes and History.
- Better Changes shows **Load more** below the history groups when another page may be available, even if the current page has only local commits or a group is collapsed.

## Usage and accounts

Use [Antigravity Accounts](mods/agy-accounts/README.md) to manage AGY logins. Usage shows quotas; it does not switch accounts.

- In `2code`, click the **Usage** gauge beside **Files** or the status-bar usage indicator to toggle the right panel. Files and Usage share one slot and remember their widths separately (defaults: 260 and 420 px). Drag the divider to resize. The Usage header aligns with the terminal tab bar and stays visible while the quota list scrolls. In expanded quota cards, the bar fills the available width and the update timestamp aligns with the reset column. Layouts without the dock still use the bottom-right popup, even if a cloned layout retains the Usage dock command.
- The gear opens **Usage Settings** in a centered, scrollable dialog. In `2code`, closing Settings with `Esc` or the back arrow returns to the open Usage panel. Direct account quota still uses the same providers and preferences.
### Refresh and cached readings

- Direct accounts and **9router** show the latest available readings as soon as Usage opens. Both refresh missing or stale data while Usage and the window are visible, with a five-minute interval per source. With Usage closed, the status bar shows cached direct-account readings without fetching new data. The header refresh button covers both sources, with a shared 30-second manual cooldown; an in-flight request is not repeated.
- Cached readings retain their original timestamps and are labeled as cached when refresh fails. Usage clears old Antigravity readings on account switch and does not reuse them after a failed fetch because its helper cannot verify account ownership. For 9router, failed or skipped connections keep their own caches; removed connections disappear after a successful batch. HTTP `401` or `429` stops the batch and pauses 9router refreshes for five minutes, without pausing direct accounts. Custom OpenAI-compatible connections remain configured in 9router but are omitted from Herdr quota checks.
- Closing Usage, switching to Files, or hiding a parent of the Usage dock stops new automatic refreshes. Opening Settings does not request a refresh; a visible Usage panel keeps its normal schedule.

### 9router setup and safety

- Live refresh requires Python 3 and uses only `http://127.0.0.1:20128`, with no proxy or redirects. The helper checks for one loopback-only listener owned by the current user, checks dashboard health, and rechecks the listener before login. If a check fails, the previous cached reading stays visible. These checks guard against configuration mistakes; local HTTP does not authenticate the listener. The helper uses the macOS login Keychain item `herdr-9router-dashboard`, account `9router-local`. Password and session cookie stay in helper memory; only normalized quota results are cached in Herdr shared state. The dashboard quota endpoint can refresh upstream credentials.

### 9router quota labels

In the 9router section, connections from the same provider appear together in slot order. Provider groups follow their first appearance in the connection list.

Usage groups recognized Antigravity readings by the quota windows supplied by 9router, such as Gemini (5h) and Gemini (Weekly). Flash Image stays separate when its own window is reported. Codex shows Review and Spark only when their windows are present. Unknown windows and older cached entries keep their numbered labels until a successful reading provides a recognized key. Herdr does not infer model names from reset times or list order, or store account display names from the dashboard.

### Reading quota colors

In AGY Accounts and Usage, quota colors follow the remaining amount: normal above 30%, yellow at 30% or less, and red at 10% or less. AGY Accounts labels each period separately; Usage keeps the selected left/used mode and exposes it in tooltips. A nonzero remainder below 1% shows `<1%`, not `0%`. `Limit reached` means no quota remains; missing readings and cache/refresh labels are separate. A reset less than a minute away shows `<1m`.

## Insights

Select the **Insights** chart icon beside **Usage** in the `2code` topbar to open or return to the workspace’s Insights tab. You can also open it from Herdr’s command palette. Insights shows recorded token usage on this computer. Filter by **Pi**, **AGY**, or both, and choose 7 days, 30 days, or All time. The tab shows recorded tokens, sessions with usage, daily activity, and top models. Large token counts use K/M/B abbreviations; hover for the exact count. All time totals cover the scanned history; its chart shows the last 90 days. This is not quota or billing data.

- **Sources:** Pi session JSONL (the `PI_CODING_AGENT_SESSION_DIR` override or the agent directory’s `sessions` folder) and AGY’s local CLI conversation SQLite files. AGY metadata is version-dependent. Undated readings contribute only to All time totals; skipped or incompatible files are reported instead of treated as zero usage.
- **Runtime:** Node.js 24 on Herdr’s PATH. Insights starts a bounded scan when the view opens or you select **Refresh**. Switching filters uses the current snapshot. There is no background polling, network access, or persistent index. Only aggregates reach the view; prompt text, session paths, and response IDs are not exported or logged. The reader does not modify session records.
- **Coverage:** Large or numerous histories can be partial. Pi counts persisted usage entries with duplicate-history detection; AGY counts recognized generation metadata. For Pi usage through 9router, the ranking uses the requested model when available, with the route alias below it. Nested model names stay intact after the first slash, and recognized trailing tags are omitted. Different response names for the same request stay in the row’s tooltip rather than splitting the ranking. If there is no usable requested model, Insights falls back to the response model. Different routes and model names without a route stay separate. A missing or invalid model label appears as **Model not recorded**; its tokens still count toward the totals. Neither source is an authoritative bill, and compressed archives are not scanned.

## Maintenance and verification

- For personal mods, use `chrome` for navigation and status bars, `background` for work areas, and `popover` for overlays. Use `raised` for controls, `hover` and `selected` for their states, and `accent` for focus. Keep palette values in theme files rather than in view builders.

- `.gitignore` is deny-by-default. When adding a personal mod, layout, theme, optional `programs.json`, or asset, review it and add only the required paths. Use `rtk git check-ignore -v -- <path>` to diagnose an omitted file.
- `main-custom` depends on bundled `sheet-side`, `sheet-tabs`, `sheet-pane`, and `files`; `2code` also uses bundled Herdr commands and dialogs. Install Herdr to supply bundled components rather than copying them into this repo. Keep relative JavaScript imports inside the owning mod directory; Herdr 0.1.21 rejects imports that resolve into sibling mods.
- Keep the repository local unless the configuration and images have been reviewed for sharing. The app or mods may still need machine-local state and credentials that are deliberately not versioned.

### What belongs in Git

| Category | Treatment |
| --- | --- |
| Shared project documentation | Track `README.md`, `VERIFICATION.md`, and `AGENTS.local.md`. Herdr’s generated guide directs agents to the local companion file when present; do not edit or track the generated guide itself. |
| Personal preferences and shortcuts | Track `settings.json` and `keys.json`. Herdr can update untouched stock shortcuts on upgrade; review changes to the tracked copy. |
| Personal layouts, themes, and assets | Track `2code`, its preview and light/dark palettes, and `main-custom`. Keep assets referenced by tracked layouts or mods with their source. |
| Personal mods | Track source, manifests, schemas, `jsconfig.json`, helpers, assets, and license notices for `2code`, `better-changes`, `agy-accounts`, `usage-limits`, and `harness-insights`. The mod editor config is scaffolded once and then kept; it is not a regenerated declaration. |
| Regenerated guides and declarations | Exclude the app-generated root guide, `frame/`, and generated declarations (`gpui-kit.d.ts`, `herdr.d.ts`, and copies inside mods). They match the installed app or mod runtime. |
| Bundled layouts, mods, icons, and themes | Exclude vendor copies. Herdr restores its own layouts and mods; clone a bundled layout or mod before customizing it. Bundled themes are excluded as vendor defaults, not because every theme file is rewritten on every start. |
| Persisted app state | Exclude `layouts/.state/`, `view.json`, `shared.json`, `data/`, `seen.json`, `installed.json`, and window state. These store remembered appearance overrides, session selections, mod state, or app bookkeeping. Some preferences live only there and are not restored by this repository. |
| Transient or machine-local files | Exclude sockets, error files, caches, temporary credential files, update metadata, editor recovery, and tooling state. Do not add credentials or account data. Keep machine-specific notes outside the allowlist by default. |

### Verify a change

Run `rtk proxy herdr-app check <mod-directory>` for affected mods and `rtk git diff --check`. For runtime, keyboard, and quota checks, follow the [verification checklist](VERIFICATION.md) in a disposable Herdr window.

[Git ignore rules](https://git-scm.com/docs/gitignore)
