# Resume

A user closes a session, or the whole app, and later continues the same conversation from the session list.

## Sub-features

- `resume-list` lists closed sessions under `Previous`, newest first (A6).
- `resume-agent` continues the conversation in Claude Code, Copilot CLI or Codex CLI (A6).
- `resume-fresh` starts any other agent again in the same folder (A6).
- `resume-forget` removes a session from the list (A6).

## How to get to it (user POV)

- Close a session, then click its row under `Previous`.
- Run `Resume Session: <name>` from the palette.

## Driving it with drive.js

Preconditions: baseline.

- **Start a fake Claude Code.** `drive session claude --command 'node "<checkout>/app/test/fake-agent.js" claude talk'`, then `drive wait '#artifactList' 'talk.md'`.
- **Close it.** `drive click '#sessionList .selected [data-close]'`, then `drive wait '#sessionList' 'Previous \(1\)'`.
- **Resume it.** `drive click '#sessionList [data-act^="resume:"]'`, then `drive wait term 'resumed-talk'`.
- **Check the record.** `cat "$RUN/scratch/profile/sessions.json"` names the conversation.

## Gotchas

- The conversation is linked within about 2 seconds. Close the session earlier and it starts fresh.
- Real Codex CLI can be driven without an account. Put a `config.toml` in `$RUN/scratch/codex` with a provider at `http://127.0.0.1:9/v1`, `sandbox_mode = "danger-full-access"` and the demo repo's lower-case path as a trusted project, and run `codex --no-daemon`.
