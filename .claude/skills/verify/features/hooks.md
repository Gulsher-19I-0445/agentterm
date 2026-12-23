# Agent hooks

A user lets Claude Code or Copilot CLI report to AgentTerm, so its status and its files are known instead of guessed.

## Sub-features

- `hooks-setup` shows the change to the agent's settings, then installs or removes the hooks (E2).
- `hooks-status` sets Working, Needs you and Idle from the agent's events (A2).
- `hooks-writes` gives a file written in a shared folder to the session whose agent reported it (C1).

## How to get to it (user POV)

- Run `Install or Remove Hooks for <agent>…` from the palette.

## Driving it with drive.js

Use the real agents: `. .claude/skills/verify/real-agents.sh hooks`.

- **Install.** `drive press Ctrl+Shift+P`, `drive type 'hooks for Claude'`, `drive press Enter`, `drive wait '#hooksDiff' AGENTTERM`, `drive click '#hooksApplyBtn'`. `cat "$RUN/scratch/claude/settings.json"` shows them.
- **Needs you.** `drive session claude --command 'claude --permission-mode default'`, wait for its input box, `drive type 'write a.txt hello'`, `drive press Enter`. `drive wait '#sessionList .selected' 'Needs you'`, then `drive press Enter` to allow it. The row goes to Idle.
- **Shared folder.** Start two with `--permission-mode acceptEdits`. Send `wait 9` to the second, go to the first with `drive press Ctrl+1` and send `write b.txt x`. The first lists one change and the second none.
- **Remove.** Run the same command again. It offers `Remove`.

## Gotchas

- Copilot asks to trust the folder and needs a few seconds before it accepts typing. Wait for `Interactive ·`.
- The scripted model answers `write`, `run`, `ask` and `wait`. Copilot CLI 1.0.129 refuses its `ask`.
