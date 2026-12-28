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

## 2code file operations

- Commit in Changes and Diff includes only the checked files. Changes staged elsewhere are not included unless selected. Finish an in-progress merge, cherry-pick, or revert in the terminal; the panel won't stage files or commit the whole index for you.
- File deletion sends items to Trash or Recycle Bin. If that fails, permanent deletion is offered as a separate action.
- In `2code`, the tab close button, tab context menu, `Cmd+W`, and `Cmd+Shift+W` check for unsaved edits on the specific tab or pane. Close a dialog with `Esc` before using the close shortcuts. Other layouts keep Herdr's native shortcuts.
- Editor tabs use the tab and pane IDs returned by the local `herdr-app` CLI, which must be on the app's PATH. If the identity cannot be verified, the guarded close does not guess. For an editor left open from an earlier configuration, save any changes, close it through Herdr, and reopen the file to register it.
- Unsaved markers and recovery copies are separate for each editor tab, even when the same file is open in two spaces. Reopening a file offers a draft from a closed tab only when exactly one matching draft is available; drafts from live tabs or multiple abandoned drafts are not automatically offered. Save & Close leaves the editor open if new edits arrive during the write. Direct Herdr commands outside the `2code` controls do not show its unsaved dialog.

## Refresh and history

- In `2code`, Files and Changes cancel the old local folder watch when you switch contexts. File events and explicit refreshes arriving during a scan are picked up by a follow-up scan. Remote folders use polling rather than local folder watches.
- Better Changes shows **Load more** below the history groups when another page may be available, even if the current page has only local commits or a group is collapsed.
- Usage Limits hides old AGY readings as soon as it sees a different selected account. The quota helper does not independently identify which account produced a reading, so AGY shows only the latest successful fetch and does not fall back to an older reading when a refresh fails. Other providers keep their existing fallback behavior.

## Maintenance

- `.gitignore` is deny-by-default. When adding a personal mod, layout, theme, optional `programs.json`, or asset, review it and add only the required paths. Use `rtk git check-ignore -v -- <path>` to diagnose an omitted file.
- `main-custom` depends on bundled `sheet-side`, `sheet-tabs`, `sheet-pane`, and `files`; `2code` also uses bundled menus and worktree UI. Install Herdr to supply bundled components rather than copying them into this repo.
- Keep the repository local unless the configuration and images have been reviewed for sharing. The app or mods may still need machine-local state and credentials that are deliberately not versioned.

[Official Herdr guide](https://herdr.dev/guide/) · [Git ignore rules](https://git-scm.com/docs/gitignore)
