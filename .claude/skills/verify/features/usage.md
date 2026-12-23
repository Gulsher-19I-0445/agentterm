# Usage

A user sees the tokens, context fill and premium requests of the active session, as its agent recorded them.

## Sub-features

- `usage-meter` shows the total in the status bar (E4).
- `usage-panel` lists each figure and the file it came from (E4).

## How to get to it (user POV)

- The meter at the right of the status bar, or `Show or Hide Usage` in the palette.

## Driving it with drive.js

Use the real agents: `. .claude/skills/verify/real-agents.sh usage`. Every reply of the scripted model reports 6,500 input tokens, 5,000 of them from the cache, and 42 output tokens.

- **Figures.** Start `claude` or `copilot`, send `wait 0`, `drive wait '#statusRight' tokens`, `drive click '#statusRight [data-act="usage"]'`, `drive read '#usagePanel'`. A second message doubles the totals but not the context.

## Gotchas

- Claude Code records no context limit, so there is no percentage.
- Premium requests stay 0 with the scripted model. Only Copilot's own models are billed.
