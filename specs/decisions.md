## Decisions

Record choices that would otherwise be questioned again.

| Date | Decision | Reason |
|---|---|---|
| 2026-12-22 | Git changes are found by comparing two trees written with a temporary index and object store | `git stash create` missed files staged later, failed during merge conflicts, and wrote to the user's repo |
| 2026-12-22 | In a shared folder, a write made while only another session was active is grouped under "Likely from other sessions" instead of hidden | The file system does not say who wrote a file, and hiding a session's own change is worse than showing someone else's |
| 2026-12-22 | "Needs you" prompts are matched on the rendered screen (`@xterm/headless`), not the raw stream | Agent UIs move the cursor and redraw, so the raw stream does not contain the prompt as readable text |
| 2026-12-22 | Mermaid diagrams are shown as `<img>` | An SVG in an image cannot run scripts or load anything |
| 2026-12-22 | Closing the window ends its sessions, and sessions left by a crashed UI are ended at the next start | Nothing can show them until A5 adds reattaching |
| 2026-12-22 | A Claude Code plan is linked to a session by tracing its process to our terminal. Copilot CLI is linked by folder and launch time | Tracing is exact, even with another Claude open in the same folder. Copilot CLI was built against 0.0.400, whose files hold no process id. 1.0.129 adds `inuse.<pid>.lock`, so it could be traced too |
| 2026-12-22 | Plan locations are read from Claude Code's transcript, not worked out from `plansDirectory` | The transcript holds the full path, so settings files and their precedence do not matter |
| 2026-12-22 | Agents' folders are checked every second instead of watched | Folders inside WSL cannot be watched from Windows, and one way is simpler than two |
| 2026-12-24 | Every action is a row in one command table, and buttons only name a command | A button cannot do something the palette does not offer |
| 2026-12-24 | A session is resumed with the conversation id read from the agent's own files, not one we choose at launch | Claude Code starts a new conversation on /clear, and Codex cannot be given an id |
| 2026-12-24 | Resuming makes a new session and drops the old record | The old terminal may still be ending, and its exit must not be taken for the new one's |
| 2026-12-24 | Hooks post to a loopback HTTP port with curl, at an address each session gets in AGENTTERM_HOOKS | curl starts fast and comes with Windows. Without the variable a hook does nothing, so agents outside AgentTerm are not affected |
| 2026-12-24 | An Escape, Ctrl+C or answer to a prompt hands the status back to the heuristics | Agents send no event when they are interrupted, so the last one would stay forever |
| 2026-12-24 | Comments are pasted into the terminal with bracketed paste, and joined into one line when the program has none | A pasted message arrives whole in every agent. Without bracketed paste each line break would send a separate message |
| 2026-12-24 | The markdown editor saves only when the user asks, and only UTF-8 files | Saving while typing would race with the agent, which edits the same file. Other encodings would be damaged |
| 2026-12-24 | One usage record that cannot be read removes all figures of that session | The sum would be too low without saying so |
| 2026-12-24 | A workspace is a repo or folder, not something the user names. A worktree session belongs to the repo it was made from | It needs no setup, and matches how sessions are started |
| 2026-12-24 | Agents end when the app closes or crashes. Keeping them running (A5) is a setting, off by default | The owner's decision: agents must not spend tokens unless the user asked for it |
| 2026-12-24 | The PTY host keeps a parsed copy of each terminal and sends its screen, not the raw output | Raw output repeats the program's questions to the terminal, and the answers would arrive as typing |
| 2026-12-24 | A program the PTY host runs is always listed, even if its folder can no longer be tracked | An agent nobody can see or stop is worse than one without a change list |
| 2026-12-24 | Pull requests go through `gh`, and the title and description are made from the session's name, commits and files | `gh` already holds the user's login. No agent is asked to write the text, so it costs nothing and cannot fail |
| 2026-12-24 | A pull request commits only the files its dialog listed, and in a shared folder only the session's own | The user agreed to those. An agent may still be writing others |
| 2026-12-24 | A hook's report beats the guess of who wrote a file, for 5 seconds after the write | A quiet agent does not look active, so a busy neighbour was credited with its file for good |
| 2026-12-28 | No session runs without the user knowing, or without an easy way to close it | The owner's decision. It also applies to agents kept running after the app closes |
| 2026-12-28 | HTML previews are not sanitized with DOMPurify. They run in a sandboxed frame | The owner confirmed the exception |
| 2026-12-28 | On Windows, `test:app` and the verify driver open the app on a hidden desktop. `--show` puts it on the screen | Test windows took the focus while the owner was working. A hidden desktop also catches the windows of child processes, and the app needs no test-only code |
| 2026-12-28 | A group lists its sessions' ids, also of closed ones. Sessions do not know their group | Removing a group is one write that touches no session, and a resumed session takes the old one's place |
| 2026-12-28 | A group ends with its last open session, so it outlives a restart only if its agents do | The owner's decision: groups are only for managing running sessions |
| 2026-12-28 | The app starts without a data file that stays locked for a second. The first write after that renames the old file to `.unreadable` | A locked file stopped the app from opening while agents ran on unseen. Without `settings.json`, agents end with the app, which is the default |
| 2026-12-28 | After a PTY ends on Windows, the host ends programs with its session's id that are still attached to its console, or that were created but never started | node-pty misses a program that is being started at that moment, so closing a session could leave its shell, and the agent in it, running unseen. A program with a console or window of its own is left alone, because the user may have opened an editor from the terminal |
| 2026-12-28 | A PTY host that does not answer is never replaced. The window opens, says so, and starts no session until the host answers or the user ends it | It was replaced after 3 seconds, and its agents ran on where nobody could see or end them |
| 2026-12-29 | In a shared folder, a write that could be this session's or another's goes in a group of its own, "Could be from another session", and pull requests leave it out and say so. This adds to the 2026-12-22 decision on shared folders | The owner's decision. Such a file was listed as each session's own, and either one's pull request committed it |
| 2026-12-29 | While an HTML preview may not use the network, the network of the whole app is off: a proxy and a DNS server that do not exist, and no direct WebRTC | Cancelling the page's requests left WebRTC calls and DNS lookups open, and both can carry data out. Nothing else in the app uses Chromium's network. A feature that needs it, such as F4 or G6, has to change this |
| 2026-12-29 | `npm audit` reports DOMPurify 3.4.17 inside Monaco 0.58.0 (GHSA-qm7q-q8h9-jg8q, GHSA-hrxw-jjj6-2g2j). It is left as it is until a newer Monaco has a fixed copy | Both need `SAFE_FOR_TEMPLATES` and a template engine, and neither Monaco nor the app uses them. `npm audit fix --force` goes back to Monaco 0.53.0, which holds the older DOMPurify 3.1.7 where npm does not see it. An npm override would not help, because the app loads Monaco's bundle, with the copy built in |
