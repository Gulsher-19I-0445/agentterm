# AgentTerm verification map

The maintained source for verifying what a user can do in AgentTerm. Read this page, then follow the matching feature file.

## Baseline preconditions

- `drive` is the function defined in [SKILL.md](../SKILL.md), with a run name of your own.
- `drive launch` printed `Ready`, and `drive doctor` shows no `FAIL`.
- Recipes that read or write the run's files use `RUN="$(cygpath "$TEMP")/agentterm-verify/<run name>"`.
- Each recipe starts from a fresh launch and runs in order. Later steps rely on earlier ones.
- Never drive an instance that this run didn't start.

## Driving conventions

- Commands are literal and run in the Bash tool. Keep the quotes.
- After starting a session, wait for the prompt before typing: `drive wait term '>$'` in PowerShell, `drive wait term '\$ *$'` in Git Bash.
- Typing goes to whatever has focus. After clicking outside the terminal, click `.term-pane.active` first.
- Long prompts wrap over several rows, so don't match a whole path.
- Follow mode is on at first, so a changed file opens by itself. Click `#outActions [data-act="follow"]` to turn it off.

## Proof and skip reporting

- Save evidence before and after the action being proved.
- Report the feature ID, such as B3, and the entry point used.
- If an entry point can't be reached, report the command and what was missing. Don't count it as verified through another one.
- If a recipe step fails, report it. Don't change the step to make it pass.

## Feature entry contract

Each file has an H1 and one paragraph, then four H2s in this order: `Sub-features`, `How to get to it (user POV)`, `Driving it with drive.js` and `Gotchas`. Leave out implementation details, except where they explain a known failure.

## Features

- [Sessions](sessions.md): start, watch, switch and close agent sessions (A1, A2, G1).
- [Usage](usage.md): tokens, context and premium requests of a session (E4).
- [Markdown editor](markdown-editor.md): edit a document beside its live preview (B7).
- [Comments](comments.md): comment on a document or a diff and send it to the agent (B5, D4).
- [Agent hooks](hooks.md): let agents report their status and files (E2, A2, C1).
- [Workspaces](workspaces.md): sessions grouped by project, each with its own layout (A7).
- [Session groups](groups.md): named groups of sessions inside a project (A12).
- [Panes](panes.md): show up to four sessions at once (A4).
- [Sessions that survive restarts](survive-restarts.md): close or crash the app and find the agents again (A5).
- [Resume](resume.md): continue a closed session's conversation (A6).
- [Command palette](command-palette.md): run any action from the keyboard (A9).
- [Launch presets](launch-presets.md): save a way of starting an agent and launch it in two keystrokes (A8).
- [Changes](changes.md): what this session changed, and what others did (C1).
- [Pull request](pull-request.md): commit, push and open a pull request, and watch its checks (D3).
- [Clickable paths](clickable-paths.md): open files and URLs from the terminal (B2).
- [Markdown preview](markdown-preview.md): read rendered documents (B3).
- [HTML preview](html-preview.md): run a page an agent wrote, without network access until the user allows it.
- [Agent plans](agent-plans.md): plans that agents write in their own folders (B1).

Not mapped: copy and paste (covered by `test:app`), WSL sessions, folders without git, and resizing panels.
