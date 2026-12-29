# CLAUDE.md

AgentTerm is a Windows-first desktop workspace for running any CLI coding agent, with plans, specs and diffs visible beside the terminal. It is an early preview that runs from source.

- `feature_map.json`: source of truth for scope, dependencies, acceptance criteria and status
- `README.md`: overview, roadmap and architecture summary

## Commands

Run these in `app/`.

- Install: `npm install`
- Run in development: `npm start`
- Test (all): `npm test`, then `npm run test:app` (drives the real app in Electron)
- Test (single file): `node --test test/links.test.js`
- Lint and type-check: TODO
- Build: TODO

## Repository layout

- `app/main.js`, `app/preload.js`: the window and its IPC
- `app/host/`: the PTY host process and the client the UI uses to reach it
- `app/lib/`: sessions, status, change tracking, shells, paths and links. No Electron imports
- `app/lib/agents/`: one adapter per agent
- `app/renderer/`: the UI, as plain scripts
- `app/test/`: tests. `test/app/` drives the real app
- `specs/`: decisions

## Workflow

1. Find the feature in `feature_map.json`. Read its `acceptance`, `depends_on` and `notes` before writing code.
2. If a dependency isn't done, say so before starting.
3. Set `status` to `in_progress`.
4. Stay within the feature's acceptance criteria. Suggest extra work instead of adding it.
5. Verify every criterion, by test where possible.
6. Set `passes` to `true` and `status` to `done` only when every criterion is verified. Otherwise, leave `passes` as `false` and report what is missing.
7. Update the `updated` date, and `README.md` if the current state or roadmap changed.

Don't change a feature's `priority`, `milestone` or `acceptance` without asking. Those are the owner's decisions.

## Architecture rules

- **PTYs belong in a separate host process** that talks to the UI over a local socket. Don't add code that ties a PTY's lifetime to the UI. A5 and G2 depend on this.
- **Agent-specific code belongs in that agent's adapter**: resume command, plan folder, transcript format, hook setup and usage data.
- **Specs and diffs share one comment model and one "send to agent" path** (B5, D4). Don't build a second one.
- **Plain PTY mode must always work by itself.** ACP (E1) and hooks (E2) are optional layers on top.
- **Maintain clean coding pattern throughout and don't stray away from the convention we follow unless asked to

## Things to watch for

- **Windows:** nothing in the core may require tmux or WSL. Handle Windows paths, WSL paths, spaces in paths and `path:line` forms.
- **Shells:** PowerShell, pwsh, Git Bash and WSL are all targets. Don't assume one shell's quoting rules work in another.
- **Untrusted content:** agent output and markdown are untrusted. Keep sanitizing rendered HTML with DOMPurify.
- **Agent transcripts:** formats are undocumented and can change. If parsing fails, show "not available", never a guessed figure.
- **User files:** never overwrite a file that changed on disk without warning. Confirm before a rollback or merge.
- **Change tracking:** a session's change list must exclude earlier uncommitted edits and other sessions' changes.

## Code conventions

TODO: add rules as they come up, especially ones a linter can't catch.

## Decisions

Record choices that would otherwise be questioned again at specs\decisions.md


## Lessons learned

When an agent repeats a mistake, add one line here saying what to do instead.