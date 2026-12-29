# Agent plans

A plan that an agent writes in its own hidden folder opens beside the session that wrote it, is labelled as a plan, and updates as the agent edits it.

## Sub-features

- `plans-claude` shows Claude Code's plan (B1).
- `plans-copilot` shows Copilot CLI's `plan.md` and `files/` (B1).
- `plans-own` shows each session only its own plans.
- `plans-live` refreshes an open plan when it changes.

## How to get to it (user POV)

- Start a Claude Code or Copilot CLI session and let it write a plan. A tab opens by itself.
- Click the plan under `ARTIFACTS` in the sidebar.

## Driving it with drive.js

Preconditions: baseline. `app/test/fake-agent.js` stands in for the real agents.

- **Claude Code plan.** `drive session claude --command "node \"$(pwd -W)/app/test/fake-agent.js\" claude one"`, then `drive wait '#mdBody' 'Plan one' --timeout 15000`. `drive wait '#breadcrumbs' 'one.md\s+Plan'` and `drive wait '#artifactList' 'one.md[^]*Plan'` match.
- **Copilot CLI plan.** `drive session copilot --command "node \"$(pwd -W)/app/test/fake-agent.js\" copilot two"`, then `drive wait '#outTabs' 'plan.md[^]*design.md' --timeout 15000` and `drive wait '#mdBody' 'Plan two|Design'`. `drive read '#artifactList'` doesn't list `one.md`.
- **Switch back.** `drive press Ctrl+PageUp`, then `drive wait '#mdBody' 'Plan one'`. `drive read '#artifactList'` lists only `one.md`. Save with `drive evidence plan-before`.
- **Live edit.** `printf '# Edited\n' > "$RUN/scratch/claude/plans/one.md"`, then `drive wait '#mdBody' 'Edited' --timeout 3000`. It must match within 3 seconds. Save with `drive evidence plan-after`.
- **Close and reopen.** `drive click '#outTabs .tab.active .close'`, then `drive wait '#outEmpty' 'Waiting for the agent'`. Reopen with `drive click '#artifactList .row' --text 'one.md'`, then `drive wait '#mdBody' 'Edited'`.

## Gotchas

- Passing with the fake agent doesn't prove that the current Claude Code or Copilot CLI still writes these files. Their formats are undocumented. Say which one you used.
- The fake agent finds its folders through `CLAUDE_CONFIG_DIR` and `COPILOT_HOME`, which `drive launch` sets. Started any other way, it would write into the user's own folders.
- Plans are looked for once a second, so allow for the delay.
- The fake agent keeps running until its session closes. `drive stop` ends it.
