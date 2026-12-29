---
name: verify
description: Drive the real AgentTerm desktop app (Electron, in app/) with mouse and keyboard to prove a change works. Use after changing anything under app/, before marking a feature_map.json criterion as verified, or when asked to run, check or screenshot the app.
---

# Verify AgentTerm

`drive.js` starts a throwaway copy of the app and sends it real mouse and keyboard events. It needs `npm install` in `app/`, Git and Node 22 or later, and adds no dependencies.

Run everything from the repository root in the **Bash tool**. Windows PowerShell drops the double quotes inside arguments. Shell functions don't survive between Bash calls, so begin each call with:

```bash
drive() { node .claude/skills/verify/drive.js "$@" --run my-task; }
```

Pick a new run name for each task. The name keeps your instance and evidence apart from other runs.

## Which check to use

- `cd app && npm test` and `npm run test:app` are the regression suites. Run them for every change. Neither opens a window on the user's screen. `test:app` takes about a minute. Add `-- <folder>` to keep its screenshots, and a part's name after it to run only that part. `-- --show` puts its windows on the screen, for a user who wants to watch. Run the two suites one after the other: together they overload the computer and time out.
- Use this skill for what they skip. `test:app` starts sessions and opens files by calling the page's own functions, so it never touches the New Agent Session dialog, sidebar buttons or shortcuts, and it can't be explored.

## Launch

```bash
drive launch
```

It prints `Ready` and the run's paths once the welcome page lists agents, normally in 1 to 2 seconds. Each run has its own:

- demo repo, with one commit and one uncommitted file, `src/before.js`
- app profile, including settings, worktrees and PTY host
- Claude Code and Copilot CLI folders, so the user's own agents are never read

Runs with different names work side by side. On Windows the app opens on a hidden desktop, so the user can keep working. It still draws and takes the driver's input, and `drive evidence` shows what it looks like.

Use `drive launch --show` only when the user wants to watch. `drive restart` keeps that choice. The window then takes focus when it opens, so ask the user not to type into it.

There is no hot reload. After editing `app/`, run `drive stop` and `drive launch`. `drive restart` reopens the app on the same profile, but the PTY host keeps its old code while a session runs.

## Doctor

```bash
drive doctor
```

Read-only. Run it first whenever something looks wrong. It checks that the process is running, the source hasn't changed since launch, the window belongs to this checkout and has loaded, and the PTY host answers if there are sessions. On `FAIL`, stop and launch again.

## Drive

| Command | Use |
|---|---|
| `drive session shell` | Start a session through the dialog. Add `--isolate` for a worktree, `--command '<cmd>'` for another program |
| `drive type 'git status' --enter` | Type into whatever has focus |
| `drive press Ctrl+Shift+N` | Send a shortcut |
| `drive click '#outTabs .tab' --text plan.md` | Click the first visible match that contains the text |
| `drive select '#mdBody p' --text 'More'` | Triple-click a paragraph, which selects it |
| `drive click-term 'src/app.js' --ctrl` | Click text shown in the active terminal, and say whether it is a link |
| `drive fill '#folderInput' 'C:\work'` | Replace an input's value |
| `drive read '#changeList'` | Print visible text. `term` means the active terminal |
| `drive wait term '>$' --timeout 5000` | Wait for text to match a regular expression |

`click` and `wait` fail with a reason and exit code 1. Never use a fixed sleep where `wait` will do.

Stable handles:

| Area | Selector |
|---|---|
| Session rows, selected row | `#sessionList .session-row`, `#sessionList .selected` |
| Close a session | `#sessionList .selected [data-close]` |
| Changes, artifacts and plans | `#changeList`, `#artifactList` |
| Output tabs, path and state | `#outTabs .tab`, `#breadcrumbs` |
| Output toolbar | `#outActions [data-act="follow"]`, also `outline`, `diff`, `preview`, `inline` |
| Command palette | `#pickInput`, `#pickList .qi-item`. Open it with `Ctrl+Shift+P` |
| Output body | `#diffHost`, `#fileHost`, `#mdBody`, `#mdOutline`, `.out-view.active` |
| Dialog | `#agentPicker [data-agent="shell"]`, `#commandInput`, `#shellInput`, `#folderInput`, `#isolateInput`, `#startBtn`, `#dialogError` |

Recipes for each feature are in [features/README.md](features/README.md). Read the matching one before driving.

Don't drive these:

- **Browse…** and **Reveal in File Explorer** open native windows that the driver can't reach. On the hidden desktop nobody can close them either.
- **Copy and paste** use the user's real clipboard. `drive press` refuses the shortcuts. `test:app` covers them with a fake clipboard.

## Evidence

```bash
drive evidence after-edit
```

This saves `after-edit.png` and `after-edit.txt`, the visible text of every panel, in `%TEMP%\agentterm-verify\<run>\evidence`. Two more files there are written for you: `actions.log` holds every command with its result, and `app.log` holds the app's console and an `OPENED <url>` line for each link sent to the browser, which is stubbed.

A proof must:

- **Use the user's path.** Click, type and press keys. Don't call `window.__agentterm` or `window.api`.
- **Show the action and its result.** Capture before and after, not only the final screen.
- **Check side effects at the source.** For a file, branch or worktree, look at the demo repo with `git` or `cat` as well as the app.
- **Look at the screenshot.** Text can match while the layout is broken.
- **Name what is fake.** `app/test/fake-agent.js` writes the files real agents write, but isn't one. It doesn't prove behavior against the real Claude Code or Copilot CLI. To run those without an account, source [real-agents.sh](real-agents.sh), which points them at a scripted model.

`%TEMP%` can be cleared. Copy evidence elsewhere if someone needs it later.

## Cleanup

```bash
drive stop
```

Always run it, also after a failure. It closes the window as a user would, ends leftover sessions and deletes the run's data, but keeps `evidence`. The PTY host exits by itself 10 seconds later, so an `electron.exe` may remain briefly. Never end `electron.exe` by name: the user may have AgentTerm open.
