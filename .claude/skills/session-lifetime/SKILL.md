---
name: session-lifetime
description: Check that no agent keeps running where the user cannot see or stop it, in every order that starting, closing, crashing and reconnecting can happen. Use when changing poc/lib/sessions.js, poc/host/, or startup and quit in poc/main.js, and when building G2.
---

# Session lifetime

**The property:** while the window is open, every running agent is in the session list. The one exception is a PTY host that does not answer when the app starts. Then the window says so, offers to end its agents, and starts no other agent until the host answers. When the app closes or crashes, every agent ends, unless the user chose to keep agents running (`keepAgentsRunning`). Then the agents that were in the list run on, and no other agent starts. `End All Sessions and Quit` always ends every agent.

**The harm if it breaks:** an agent keeps editing files and spending money, and nothing on screen shows it or can stop it.

The UI's main process and the PTY host are separate processes, so the property depends on the order of events between them. `SessionLifetime.tla` is a small model of those events, and TLC tries every order. `replay.js` runs eight important orders on the real `Sessions`, `PtyHost` and host process.

## Run it

From the repository root, in about 10 seconds:

```bash
node .claude/skills/session-lifetime/check.js
```

It needs `npm install` in `poc/`, Git, and Java 11 or later (from `JAVA_HOME` or `PATH`). The first run downloads TLC 1.7.4, checks its checksum and keeps it in `~/.cache/agentterm-tla`. It opens no window and uses only temporary folders.

| Exit code | Meaning | Do this |
|---|---|---|
| 0 | The property holds | Nothing |
| 1 | `BROKEN` | See [When it breaks](#when-it-breaks) |
| 2 | Covered code changed since the sync commit, and nothing broke | See [When covered code changes](#when-covered-code-changes) |

**A model pass says nothing about code the model does not describe.** After a change to covered code, exit code 2 is a request to compare the two, not a pass.

## Fixed finding

A session still starting when the window closed could start its agent after `closeAll()` had closed every session, and the agent ran on after the app quit. Found and fixed on 2026-12-23: `closeAll()`, and since A5 also `detachAll()`, sets `#closing`, and `create()` throws if it is set. There must be no `await` between that test and `host.spawn`. The regression test is in `poc/test/sessions.test.js`.

## What is covered

Sync commit: `f5d6b6f`

The model was last compared with the code at that commit.

| Code | In the model |
|---|---|
| `poc/main.js` `app.whenReady`, `window-all-closed` | `StartApp`, `CloseWindow`, `QuitApp`, `ChangeSetting`; constant `ReattachesFirst` |
| `poc/lib/sessions.js` `Sessions.reattach`, `#continue`, `endUnanswered`, `#use`, `#host` | `Reattach`, `HostAnswers`, `EndUnanswered`, `HostOpens`, `HostFailsToOpen`, `HostLost`; constant `ListsRunning` |
| `poc/lib/sessions.js` `Sessions.create`, `Session.start` | `StartSession`, `AskForHost`, `SpawnSession`; constant `RefusesWhenClosing` |
| `poc/lib/sessions.js` `Sessions.close`, `closeAll`, `detachAll`, `#stop`, `keepRunning`, `Session.dispose`, `detach` | `CloseSession`, `LeaveSessions`; constants `KillsOnClose`, `ClosesEach` |
| `poc/host/client.js` `PtyHost.find`, `open`, `end`, `spawn`, `kill`, `close` | `Reattach`, `HostAnswers`, `EndUnanswered`, `HostOpens`, and the messages in `pipe`; constant `WaitsForHost` |
| `poc/host/host.js` `handlers`, `exitWhenUnused`, `proc.onExit` | `HostHandlesMessage`, `HostEndsAbandoned`, `HostExitsUnused`, `ProgramExits`; constant `EndsAbandoned` |
| `poc/host/protocol.js` | Messages arrive whole and in order |

One action is one run of JavaScript between two `await`s or events. Constants say which protections the code has. Their values in `SessionLifetime.cfg` describe the code as it is.

**Bounds:** 3 sessions, 3 starts of the app, any number of host crashes.

**Assumptions:**

1. The host handles everything a dead UI sent before it answers a new UI's `hello`. The old data is already in its pipe when the new connection is made.
2. When `find()` says there is no host, there is none. It says so only if there is no address file, or nothing listens at its address. A host that is slow, or whose address file is locked, is waited for. Until 2026-12-28 it was taken for gone, and its agents could be lost for good.
3. Once `closeAll()` or `detachAll()` returns, `app.quit()` ends the process before another `create()` can connect and spawn.
4. `kill` ends the PTY, and a PTY ends with its host process. node-pty misses a program that is being started at that moment, so `poc/host/leftovers.js` ends what is left about a second later. `poc/test/leftovers.test.js` covers it. If the host process itself is ended within that second, what was left runs on.
5. Every tracker takes time to dispose, as git trackers do.
6. Only one UI runs at a time (`app.requestSingleInstanceLock`).
7. The host handles a `keepRunning` message before it sees the socket that sent it close. A change of the setting and the host's knowledge of it are therefore one step. A host that does not answer learns of a change only when it does. If the app crashes before that, its agents run on until the next start lists them.

**Not covered:** programs that detach from their terminal, sessions that fail to spawn, worktrees or branches left behind, what the renderer draws, and macOS or Linux behavior.

## When covered code changes

1. Read `git diff f5d6b6f -- poc/main.js poc/lib/sessions.js poc/host` (use the current sync commit), including uncommitted changes.
2. For each changed function in the table, check that its action still does the same things in the same uninterrupted step. A new `await` splits a step in two. A removed one joins two.
3. If a protection was added or removed, change its constant in `SessionLifetime.cfg`. If the steps changed, change the action in `SessionLifetime.tla`. If you add a protection, add a constant for it and a line in `VARIANTS` in `check.js` that shows the rules break without it.
4. If the change affects an order that `replay.js` runs, or adds one that matters, update its scenarios too.
5. Run the check. When the model describes the code at a new commit, and only then, put that commit in the `Sync commit` line. Never move it only to make exit code 2 go away.

Until A5 the first promise was that closing the window ends every agent. A5 needs agents that can run on, and on 2026-12-24 the owner decided that they do so only when the user asks. `AgentsEndWithTheApp`, `EndingEndsEveryAgent` and `ClosedWindowStartsNothing` replace `ClosingEndsEveryAgent`.

## When it breaks

Read a TLC result with the pstack `/statechart` skill, which shows each broken rule as its shortest path. If it cannot find TLC, follow its message and point it at the jar in `~/.cache/agentterm-tla`. The numbered steps that `check.js` prints are the same path in this code's words.

- **`Real code` line broken:** a real bug. The scenario of that name in `replay.js` is the repro.
- **`Model` line broken, with steps:** follow the steps in the code. If every step can happen in that order, it is a real bug: add the order to `replay.js` and watch it fail there. If a step cannot happen, the model is wrong: correct the action, and say which code shows it.
- **`breaks as it should when` broken:** the model no longer notices that a protection is missing, so its passes mean nothing. Fix this first.

Never weaken a rule, a bound or an assumption to get a pass. Report the finding to the user instead.
