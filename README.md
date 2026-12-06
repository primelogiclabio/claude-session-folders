# session-folders

A Claude Code mod that shows **every folder the session can reach** in a pane
beside the chat: the folder it started in and each folder added to it, with
each one's git branch. The list stays current as folders are added and
branches change, and a button adds another folder.

```
Session folders
4 folders
C:\src\my-plugin  main start
C:\src\my-marketplace  release/1.2
C:\src\docs  detached @ 1a2b3c4
C:\src\notes  no git

[ Add folder ]  [ Refresh ]
```

A session often spans several folders: a plugin and its marketplace, a docs
repo, a notes folder. Folders can come from the `--add-dir` flag, from
`permissions.additionalDirectories` in a settings file, or from an `/add-dir`
typed somewhere back in the transcript, and nothing shows the whole list.
Each folder also has its own branch, so work across repos can land on the
wrong one in one of them. The pane shows both.

## Using it

The pane opens when a session starts (turn that off with the `showPane`
option).

- **Rows:** the start folder first, marked `start`, then every added folder
  in the order Claude Code lists them. Paths stay absolute. When the pane is
  too narrow, a path is cut in the middle so the folder's name stays visible.
- **Live:** a folder added any way, from the pane, `/add-dir` or the desktop
  app, shows up at once. Branches are read again after each turn, since
  branches change when git runs, and git runs inside turns.
- **Buttons:** **Add folder** (`a`) and **Refresh** (`r`). A pane's keys work
  while the pane has focus; click it first.

| What git reports | The pane shows |
| --- | --- |
| on a branch | the branch name |
| detached HEAD | `detached @ 1a2b3c4` |
| not inside a repo | `no git` |
| the folder no longer exists | `missing` |
| no answer within 5 seconds, or one it can't read (such as git refusing a folder it doesn't trust) | `?` |
| not read yet: a folder just added | `…` |
| git isn't installed | `git not found`, once, under the list |

The pane takes its colours from your theme, so they suit light and dark: the
header and the `start` mark in Claude's orange, branch names in the
suggestion colour, `detached` in the warning colour and `missing` in the
error colour. `no git`, `?` and `…` stay dim. The words are the same with or
without colour, and the `colour` option turns it off.

| Command | Does |
| --- | --- |
| `/folders` | Shows or hides the pane |
| `/folders show` / `hide` | Shows it, or hides it |
| `/folders text` | Prints the list in the transcript, with branches |
| `/folders add` | Asks which folder to add, as **Add folder** does |
| `/folders add <path>` | Adds that folder without asking. A relative path starts at the start folder. |
| `/folders help` | Lists these |

### Adding a folder

**Add folder** asks which folder to add. It suggests up to three folders
beside the start folder that are git repos and aren't in the session yet,
the most recently used first. The question needs at least two choices, so
in the CLI it suggests none unless at least two are left. Any other path
goes under **Other**:

- A relative path starts at the start folder, not wherever the shell has
  `cd`'d to.
- A `~` path is passed on as typed.
- The mod checks the path exists, is a folder, and isn't in the list yet.

The mod can't change the folder list itself. Claude Code or the desktop app
does the adding, with its own checks:

- **CLI:** it runs Claude Code's own `/add-dir <path>`, as if you typed it.
  The folder is added for this session.
- **Desktop app, Code tab:** the app has no `/add-dir`, so the mod asks the
  app for the folder through the app's own folder access. The app may ask you
  to approve it. The dialog adds **Browse…**, which opens the app's folder
  picker, so one suggestion is enough there. With none, the picker opens
  at once.
- **Where neither is available,** such as a headless `claude -p` run,
  **Add folder** hides.

### Seasonal touches

From 1 December to 6 January the pane dresses up for Christmas:

- The header reads "4 folders under the tree".
- The start folder is marked `★ start`.
- **Refresh** becomes **Check it twice**, still on `r`.
- Branch names stay as they are. The other states change:

| State | In season |
| --- | --- |
| `no git` | `coal` |
| `missing` | `lost in the snow` |
| `?` | `snowed in` |
| `detached @ 1a2b3c4` | `off the sleigh @ 1a2b3c4` |
| `…` | `checking it twice…` |

The colours turn red and green: the header green, branch names alternating
green and red down the list, and the `★ start` star gold.

This is in the pane only: `/folders text` stays a plain list. The `season`
option turns it off, or on all year.

## Where it works

| Where | What works |
| --- | --- |
| Claude Code CLI | Everything |
| Desktop app, Code tab | Everything: the pane, branches, `/folders`, **Add folder** through the app's folder access, and **Browse…**. Not in WSL sessions, where plugins aren't available. |
| VS Code extension chat panel | Not checked. Mods draw no panes there. |
| claude.ai web, desktop Chat, Cowork, mobile, cloud sessions | Nothing. Mods run only inside Claude Code ([where mods run](https://code.claude.com/docs/en/plugins/mods/overview#where-mods-run)). |

It needs Claude Code 2.1.335 or newer, and git to read the branches.

## Options

Set these in `/config`, or with
`claude plugin configure session-folders@claude-tools`:

| Option | Default | |
| --- | --- | --- |
| `showPane` | `true` | Open the pane when a session starts. Off: `/folders` shows it. |
| `season` | `auto` | `auto`: the seasonal touches from 1 December to 6 January. `off`: a plain pane all year. `always`: festive all year. |
| `colour` | `true` | Colour the pane with your theme's colours. Off: plain text, with the empty states dim. |

## Install

One line installs it, in either of two places:

- **Inside a Claude Code session** (CLI or desktop Code tab, 2.1.275+), type:
  ```
  /plugin install session-folders --marketplace primelogiclabio/claude-tools
  ```
- **From a terminal** (PowerShell, bash; CLI 2.1.292+), run:
  ```
  claude plugin install session-folders --marketplace primelogiclabio/claude-tools
  ```

Both add the `claude-tools` marketplace first if you haven't added it yet.
The [repo README](https://github.com/primelogiclabio/claude-tools#installing) has the full steps.

## Developing

From this folder:

```sh
claude plugin validate .
claude plugin test .
claude --plugin-dir .
```

- `hooks/folders.ts` holds the plain logic: merging the folder list, reading
  git's answers, suggestions, path checks, the add route and the text list,
  with no engine calls.
- `hooks/season.ts` holds the seasonal dates and labels.
- `hooks/colour.ts` holds which theme colour each part of the pane takes.
- `hooks/register.tsx` holds the pane, `/folders` and the event hooks.
- `types/index.d.ts` declares the values the mod keeps in `$.state`.

## License

MIT, see [LICENSE](LICENSE).
