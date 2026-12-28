# Antigravity accounts

Keeps one saved row per Google account signed in to the Antigravity CLI (`agy`) on
macOS, and moves the machine's single `agy` login between them with one click.
Nothing rotates, pools or balances accounts on its own: you choose the account, the
mod copies the keychain item.

Open it from the command palette (**Antigravity accounts**) or with
`herdr-app do mod.open '{"name":"agy-accounts"}'`.

## What the panel shows

- **SIGNED IN** — the account `agy` reports right now, its quota, and the keychain
  item that holds it (`keychain: gemini / antigravity-unified`).
- **agy session(s)** — every running `agy` terminal, with `Restart` and `Restart all`
  because a running session keeps the token it started with (`Restart all` skips
  `working` sessions so active turns are not interrupted).
- **SAVED** — one row per saved account: `Use` switches to it, `Forget` deletes its
  saved copy (the live login is untouched).
- **Save current account** — stores the login `agy` is signed in to under its own row.
- **Add account** — saves the current login, signs out, and hands the terminal back so
  the next account can be signed in.

The panel refreshes active login state and quota every 60 seconds while the window is
visible.

## Where things live

| What | Where |
|---|---|
| Live login | macOS keychain, service `gemini` |
| Saved logins | macOS keychain, service `herdr-agy-<email-slug>` |
| Account list, quota cache | `shared.json` key `agy-accounts.v1` (no credentials) |
| Temporary keychain command files | `mods/agy-accounts/.tmp/` (0700, files 0600, removed after each write) |

Credentials never travel through argv: a write goes through `security -i` fed from a
`0600` command file that is deleted afterwards, so the value never appears in a
process list, a log or a saved file.

## The keychain account name is not permanent

`agy` 1.5.30 renamed the keychain account it stores its login under from
`antigravity` to `antigravity-unified` and left the old item behind. Reading one fixed
name therefore returns an older, still-valid-looking credential, and every quota
reading (which always describes the account `agy` is really using) then gets stamped
onto the wrong account. The mod handles this by:

1. listing both names, newest first (`io/keychain.js` → `LIVE_ACCOUNTS`);
2. asking `agy login --status`, which names the signed-in account and reads no secret;
3. choosing the item whose decoded email matches that answer, falling back to the one
   that exists;
4. pausing switching and saying so when the two disagree.

If a future CLI renames the account again, add the new name to the front of
`LIVE_ACCOUNTS`. Nothing in the saved-account items has to change: they use the mod's
own label and are never read by `agy`.

Quota readings are stored with the email they came from (`quota.email`), and a row
only ever shows its own reading. Quota cached before this rule existed has no owner
and is ignored until the account is used again.

## Accounts, one login at a time

`agy` holds a single login. Before replacing it, the mod must be able to read the
live item or confirm that it is missing. A read error cancels the switch without
writing. If a successful write cannot be verified by reading it back, the mod
tries to restore the previous login, or removes the new item if there was no
previous login. Running `agy` sessions keep the token they started with, so
restart them from the panel after switching. If the outgoing account already
has a saved copy, the mod updates that copy when its token has changed.

Signed out, the panel says so and `Add account` puts you in front of an `agy` screen
(it focuses the running one, else opens a tab) so `/login` can run; `Save current
account` stays disabled until there is a login to store. Nothing on the panel signs in
by itself. To start over completely, run `agy logout` from a terminal first — pressing
`Add account` while signed in would save that login before signing out.

## Checks

```sh
herdr-app check ~/.config/herdr-app/mods/agy-accounts
agy login --status        # who agy thinks is signed in
agy usage --json          # the live account's quota
```

`check` loads the mod with `checking()` set, which stops it before it reads the
keychain or starts `agy`.

## If something looks wrong

| Symptom | Meaning |
|---|---|
| `agy is signed in as ... but keychain item ... holds ...` | `agy login --status` and the stored credential name different accounts, so switching is paused. Run `agy logout`, then `agy login`, then `Refresh`. |
| Row says `quota unknown until this account is used once` | The reading belongs to another account or predates the owner rule. Use the account once and it fills in. |
| Panel says `signed out` | No login is stored. Press `Add account` to reach an agy screen, run `/login`, then `Save current account`. |
| `The keychain is locked` | Unlock the login keychain and retry. |
| Switch says it worked but `agy` still shows the old account | A running session: press `Restart` on that row. |
