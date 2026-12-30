# Verifying the Herdr configuration

Use this checklist for changes to layouts, mods, or their runtime wiring. Run the checks relevant to the change. For layout selection and daily workflows, start with the [README](README.md).

## Isolate the test window

Use a disposable Git repo and a separate Herdr window. `HERDR_APP_HOME` selects the app’s config and control socket, but does not isolate the core by itself. Give both the app and `hc` a unique `HC_SESSION`, a scratch `HC_SOCKET`, and scratch XDG config, state, data, and runtime directories. Keep the scratch app home and fixture repo under the test `HOME` so mod file access sees both. Verify the scratch socket and empty core before opening a fixture space. Disable updates and telemetry, and leave account and quota mods unopened or hidden when testing without provider access.

Run `rtk proxy herdr-app check <mod-directory>` for each affected mod. This checks the initial render, not deferred rows, later callbacks, or native input. Inspect both `herdr-app status` and the scratch app log after the interactive checks.

## Projects, panes, and keyboard controls

- In the expanded `2code` sidebar, check that consecutive project groups have extra space between them while terminal rows within a project stay compact. Fold the sidebar to its compact rail and confirm its icon spacing is unchanged.

- In `2code`, use the `+` beside an open project: expect one new terminal tab in that space and no popup. Try a saved project with no open space: expect one space and one terminal. Using `+` again should reuse that space. Confirm the top tab strip shows **New Terminal** without a template dropdown.

- In `2code` and `main-custom`, split a tab and zoom and unzoom a pane in Paper and Graphite. The tab indicator should appear only while the pane is zoomed. In `2code`, request close on a zoomed editor with unsaved changes and cancel; the tab and file should remain unchanged. Request close again and save; only the editor tab should close, and the draft should be written to its file.

- In Paper and Graphite, open a `2code` menu by shortcut and check that `↑` from the first item wraps to the last, `Enter` activates only the highlighted item, and `Esc` dismisses the menu. In Usage Settings, check forward and reverse `Tab` order, visible focus, and a single toggle per `Space`. In Better Changes, open **Options** and **Commit options** from their triggers; check that navigation skips headings, `Esc` returns focus to the trigger, and changing commit mode leaves `HEAD` unchanged. Use a disposable repo for this check.

- In a short File Prompt, check that a long path does not push the input out of view and that a long error scrolls without moving Cancel or Create. Use Tab and Shift+Tab to check visible focus, skip disabled actions, and activate a focused button once with Enter or Space. In Finder and Branches, move past the visible rows and confirm the selection scrolls into view; Branches should skip the current branch and branches in use by other worktrees. In the disposable repo, create a file, rename it, create a folder, and confirm an invalid name such as `../outside` leaves the dialog open without writing outside the target folder.

- Exercise `Cmd+W`, `Cmd+Shift+W`, and the tab menu in the scratch window. The app command bus can exercise mod commands without GUI automation, but does not verify keyboard routing or pointer clicks.

## Files, Diff, and editor recovery

- Modify a tracked fixture file and add an untracked one. Confirm Files and the Diff dialog show both with the expected markers. Open Diff with Files visible and hidden, and confirm it does not toggle Files. Browse Changes and History, including a filename with brackets or glob characters, and confirm the index, working tree, and HEAD stay unchanged. Compare the topbar badge with the sum of additions and deletions in the Changes list, including a filename with a tab or newline and a repo without a first commit where a staged file has further unstaged edits. In a repo with a commit, also check a staged rename with unstaged edits and confirm both views report zero for a clean checkout. To verify live refresh separately, commit the fixture changes from the terminal with Herdr still open, then check that the badge returns to zero and the reopened Changes list is empty. A clean result after restarting does not prove the live transition. For a long text diff, check that prose and a long token without spaces wrap in both modes. Add a review note to a wrapped line in Unified and confirm it retains the original line number and full text. For an image change, check that **Before / After** actually renders; cache files alone do not prove the preview works.

- Start a terminal in a disposable space, change its working directory to a different fixture repository, then focus an editor in the same space. Files and Diff should use that terminal's live folder; the topbar must not borrow a branch from an unrelated pane. In Diff, click a changed row in **Split** and confirm no comment editor opens. Switch to **Unified**, add a note to a removed line, and check that the review queue contains that line. Starting a new selection after selecting a range must clear the previous draft.

- Open the fixture file, edit it, and request close. Cancel must leave the tab and disk unchanged. Save and close must write the new contents and close only that editor. Reopen to check that the old close request does not replay.

- With an unsaved editor open, change the fixture again from outside Herdr before confirming Save and Close. Check that the external edit stays on disk and the editor remains open with its unsaved changes. Close only the disposable tab directly and reopen the file: confirm the recovery banner appears without replacing the disk contents.

### Responsive previews

- At 100% and 150% zoom in Paper and Graphite, open Diff in a short, narrow window. Use a landscape image on one side and a portrait image on the other. Open both images as editor tabs and split their panes to check that the previews shrink to fit, then close the extra split to confirm they expand again; a small image should retain its original size when there is room. With a note in the Review queue, verify both previews fit and the file list and toolbar remain usable, and a long Trash error can scroll without moving the confirmation actions.

## Usage and quota readings

Switch between Files and Usage after resizing each and verify their widths are restored independently. Check that Usage docks on the right in `2code`, its Settings dialog opens centered without hiding the panel, and `main-custom` still opens the bottom-right popup. Use stubbed quota helpers when checking that hiding Usage stops new 9router refreshes.

- For 9router, verify its listener is `127.0.0.1:20128` only. `/api/health` can be checked without login. To exercise login and verify connectivity without refreshing provider credentials, stop after listing active connections; the per-connection quota endpoint may refresh credentials. Use a local HTTP fixture for rate limits, partial batches, and cached fallback.
- With fixture 9router readings, interleave provider connections and include slots 2 and 10. Check that cards appear together by provider in first-appearance order and sort by numeric slot within each group. Also check the Antigravity icon and label, the Gemini session and weekly groups, the separate Flash Image window, and the Codex Review and Spark labels. Include a malformed or missing session group and confirm its model rows keep their numbered fallbacks. Simulate a failed refresh from an older numbered cache, then a successful refresh with recognized keys; only the successful reading should replace the cached labels.
- With fixture readings in Paper and Graphite, check 31%, 30%, 10%, a positive remainder below 1%, zero, and a missing reading. Verify that a low 5-hour quota does not color a healthy weekly quota, that Usage left/used mode preserves the severity, and that a reset 45 seconds away shows `<1m`.
- With stubbed quota helpers, open Usage and verify both sources refresh when due. Press the header refresh button twice within 30 seconds, then simulate a 9router `429`: the cached reading should retain its timestamp, and direct accounts should still refresh after the manual cooldown. Switch to Files or hide an ancestor of the active Usage dock and advance the test clock; neither source should start a new request until Usage is visible again. In a disposable clone, remove the Usage dock but keep the status-bar command and confirm the status indicator opens the popup instead. Verify that opening the popup resumes due refreshes and closing it stops new requests, both in the clone and in `main-custom`.
