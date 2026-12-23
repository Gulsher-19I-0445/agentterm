-------------------------- MODULE SessionLifetime --------------------------
\* Who can still see a running agent? The UI's main process and the PTY host are separate
\* processes joined by a local socket. This model runs their steps in every order.
\*
\* One action is one uninterrupted run of JavaScript, from one `await` or event to the next.
\* Each action names the code it stands for (paths are under poc/). SKILL.md has the coverage table.
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
  Ids,               \* sessions the user may start
  MaxStarts,         \* how many times the app may be started
  RefusesWhenClosing,\* Sessions.create gives up if closeAll() has begun
  ReattachesFirst,   \* main.js awaits sessions.reattach() before createWindow()
  ListsRunning,      \* Sessions.#use lists every program in host.running
  KillsOnClose,      \* Session.dispose calls host.kill
  EndsAbandoned,     \* the PTY host ends its PTYs when the last UI goes away, unless told to keep them
  ClosesEach,        \* Sessions.closeAll closes every session before host.close()
  HostCanStall       \* PtyHost.find can give up (REPLY_TIMEOUT_MS) on a host that is alive

VARIABLES
  ui,       \* "off", "starting" (in reattach), "open", "closing" (in #stop), "disposing" (#stop, sessions left)
  keep,     \* the setting keepAgentsRunning. The host learns it in #use and at each change, and handles that
            \* message before it can see the UI go away, so one variable stands for both
  ending,   \* closeAll: the setting is off, or the user chose End All Sessions and Quit. Otherwise detachAll
  kept,     \* the sessions in the list when the window was closed
  exit,     \* how the UI last ended: "never", "closed", "ended", "crashed"
  starts,
  promise,  \* Sessions.#hostPromise: "none", "opening", "ready"
  waiters,  \* who awaits #hostPromise, in the order they will resume: session ids and "stop"
  sock,     \* the UI's socket: "none", "open", "dead" (host gone, 'close' event not yet handled)
  create,   \* Sessions.create per id: "no", "tracking" (git and tracker), "connecting" (await #host()), "spawned", "over"
  byId,     \* Sessions.#byId: the sessions the UI can show and close
  host,     \* "none", "up"
  pipe,     \* messages the UI has sent and the host has not handled
  pty,      \* the host's `ptys`
  stray     \* PTYs of a stalled host whose address was overwritten

vars == <<ui, keep, ending, kept, exit, starts, promise, waiters, sock, create, byId, host, pipe, pty, stray>>
uiVars == <<promise, waiters, sock, create, byId, keep, ending, kept>>

Init ==
  /\ ui = "off" /\ exit = "never" /\ starts = 0 /\ keep = FALSE /\ ending = FALSE /\ kept = {}
  /\ promise = "none" /\ waiters = <<>> /\ sock = "none"
  /\ create = [i \in Ids |-> "no"] /\ byId = {}
  /\ host = "none" /\ pipe = <<>> /\ pty = {} /\ stray = {}

Msg(type, id) == [type |-> type, id |-> id]
RECURSIVE Kills(_)
Kills(S) == IF S = {} THEN <<>> ELSE LET i == CHOOSE x \in S : TRUE IN <<Msg("kill", i)>> \o Kills(S \ {i})
Send(msgs) == pipe' = IF sock = "open" THEN pipe \o msgs ELSE pipe

HowEnded(all) == IF all THEN "ended" ELSE "closed"

Running == ui \in {"open", "closing", "disposing"}
\* Waiters of a settled promise resume as microtasks, before the UI handles any other event.
Idle == ~(promise = "ready" /\ waiters # <<>>)

\* The UI process is gone: its memory with it. What it wrote to the socket still arrives.
Gone(how) ==
  /\ ui' = "off" /\ exit' = how
  /\ promise' = "none" /\ waiters' = <<>> /\ sock' = "none" /\ byId' = {}
  /\ create' = [i \in Ids |-> IF create[i] = "no" THEN "no" ELSE "over"]

---------------------------------------------------------------------------
\* UI: starting and stopping

StartApp == \* main.js app.whenReady
  /\ ui = "off" /\ starts < MaxStarts
  /\ starts' = starts + 1
  /\ ui' = IF ReattachesFirst THEN "starting" ELSE "open"
  /\ UNCHANGED <<exit, uiVars, host, pipe, pty, stray>>

\* Sessions.reattach. A program that exits while its tracker is reopened is not listed, which breaks no rule.
\* The host answers `hello` only after what the dead UI had sent (SKILL.md, assumption 1).
Reattach ==
  /\ ui = "starting" /\ ui' = "open"
  /\ \/ /\ host = "none" /\ UNCHANGED <<promise, sock, pipe, byId>>
     \/ /\ host = "up" /\ pipe = <<>>
        /\ promise' = "ready" /\ sock' = "open" /\ UNCHANGED pipe
        /\ byId' = IF ListsRunning THEN pty ELSE {}
     \/ /\ host = "up" /\ HostCanStall /\ UNCHANGED <<promise, sock, pipe, byId>> \* find() returned null
  /\ UNCHANGED <<keep, ending, kept, exit, starts, waiters, create, host, pty, stray>>

CloseWindow(all) == \* main.js window-all-closed, Sessions.#stop up to its first await
  /\ ui = "open" /\ Idle /\ (all \/ keep) /\ ending' = all /\ kept' = byId /\ UNCHANGED keep
  /\ \/ promise = "none" /\ Gone(HowEnded(all))
     \/ promise # "none" /\ ui' = "closing" /\ waiters' = Append(waiters, "stop")
        /\ UNCHANGED <<exit, promise, sock, create, byId>>
  /\ UNCHANGED <<starts, host, pipe, pty, stray>>

LeaveSessions == \* Sessions.#stop: Promise.allSettled of close for every session, or of detach, which kills nothing
  /\ ui = "closing" /\ promise = "ready" /\ waiters # <<>> /\ Head(waiters) = "stop"
  /\ Send(IF ending /\ ClosesEach /\ KillsOnClose THEN Kills(byId) ELSE <<>>)
  /\ IF ClosesEach /\ byId # {}
     THEN /\ ui' = "disposing" /\ byId' = {} /\ waiters' = Tail(waiters) \* waits for tracker.dispose() or settle()
          /\ UNCHANGED <<exit, promise, sock, create>>
     ELSE Gone(HowEnded(ending)) \* nothing to wait for, so no other event can run before host.close()
  /\ UNCHANGED <<keep, ending, kept, starts, host, pty, stray>>

QuitApp == \* Sessions.#stop: every tracker is finished, host.close(); then app.quit()
  /\ ui = "disposing" /\ Idle /\ Gone(HowEnded(ending))
  /\ UNCHANGED <<keep, ending, kept, starts, host, pipe, pty, stray>>

CrashApp ==
  /\ ui # "off" /\ Gone("crashed")
  /\ UNCHANGED <<keep, ending, kept, starts, host, pipe, pty, stray>>

---------------------------------------------------------------------------
\* UI: sessions

ChangeSetting == \* ipc settings:keepAgentsRunning -> Sessions.keepRunning
  /\ ui = "open" /\ Idle /\ keep' = ~keep
  /\ UNCHANGED <<ui, ending, kept, exit, starts, promise, waiters, sock, create, byId, host, pipe, pty, stray>>

StartSession(i) == \* Sessions.create, up to the git and tracker awaits
  /\ ui = "open" /\ Idle /\ create[i] = "no"
  /\ create' = [create EXCEPT ![i] = "tracking"]
  /\ UNCHANGED <<ui, keep, ending, kept, exit, starts, promise, waiters, sock, byId, host, pipe, pty, stray>>

AskForHost(i) == \* Sessions.create: `await this.#host()`
  /\ Running /\ Idle /\ create[i] = "tracking"
  /\ create' = [create EXCEPT ![i] = "connecting"]
  /\ promise' = IF promise = "none" THEN "opening" ELSE promise
  /\ waiters' = Append(waiters, i)
  /\ UNCHANGED <<ui, keep, ending, kept, exit, starts, sock, byId, host, pipe, pty, stray>>

SpawnSession(i) == \* Sessions.create: byId.set, then session.start -> host.spawn, with no await between
  /\ Running /\ promise = "ready" /\ waiters # <<>> /\ Head(waiters) = i
  /\ waiters' = Tail(waiters)
  /\ IF RefusesWhenClosing /\ ui # "open"
     THEN /\ create' = [create EXCEPT ![i] = "over"] /\ UNCHANGED <<byId, pipe>>
     ELSE /\ create' = [create EXCEPT ![i] = "spawned"] /\ byId' = byId \cup {i} /\ Send(<<Msg("spawn", i)>>)
  /\ UNCHANGED <<ui, keep, ending, kept, exit, starts, promise, sock, host, pty, stray>>

CloseSession(i) == \* ipc session:kill -> Sessions.close -> Session.dispose
  /\ ui = "open" /\ Idle /\ i \in byId
  /\ byId' = byId \ {i}
  /\ Send(IF KillsOnClose THEN <<Msg("kill", i)>> ELSE <<>>)
  /\ UNCHANGED <<ui, keep, ending, kept, exit, starts, promise, waiters, sock, create, host, pty, stray>>

HostOpens == \* PtyHost.open, then Sessions.#use
  /\ Running /\ promise = "opening"
  /\ promise' = "ready" /\ sock' = "open" /\ host' = "up"
  /\ \/ /\ pipe = <<>> /\ byId' = IF ListsRunning THEN byId \cup pty ELSE byId
        /\ UNCHANGED <<pipe, pty, stray>>
     \/ /\ HostCanStall /\ host = "up" /\ pipe = <<>> \* find() returned null: a second host replaces the first
        /\ stray' = stray \cup pty /\ pty' = {} /\ pipe' = <<>> /\ UNCHANGED byId
  /\ UNCHANGED <<ui, keep, ending, kept, exit, starts, waiters, create>>

HostFailsToOpen == \* #host()'s catch. Everyone waiting is rejected, and #stop's rejection quits the app
  /\ Running /\ promise = "opening"
  /\ IF ui = "closing" THEN Gone(HowEnded(ending))
     ELSE /\ promise' = "none" /\ waiters' = <<>>
          /\ create' = [i \in Ids |-> IF create[i] = "connecting" THEN "over" ELSE create[i]]
          /\ UNCHANGED <<ui, exit, sock, byId>>
  /\ UNCHANGED <<keep, ending, kept, starts, host, pipe, pty, stray>>

HostLost == \* the socket's 'close' event -> 'lost' in Sessions.#use
  /\ Running /\ Idle /\ sock = "dead"
  /\ sock' = "none" /\ promise' = "none"
  /\ UNCHANGED <<ui, keep, ending, kept, exit, starts, waiters, create, byId, host, pipe, pty, stray>>

---------------------------------------------------------------------------
\* PTY host

HostHandlesMessage == \* host/host.js handlers
  /\ host = "up" /\ pipe # <<>>
  /\ LET m == Head(pipe) IN pty' = IF m.type = "spawn" THEN pty \cup {m.id} ELSE pty \ {m.id}
  /\ pipe' = Tail(pipe)
  /\ UNCHANGED <<ui, exit, starts, uiVars, host, stray>>

HostEndsAbandoned == \* host/host.js socket 'close'. A new UI may connect first, and then lists them
  /\ EndsAbandoned /\ ~keep /\ host = "up" /\ sock = "none" /\ pipe = <<>> /\ pty # {} /\ pty' = {}
  /\ UNCHANGED <<ui, exit, starts, uiVars, host, pipe, stray>>

ProgramExits(i) == \* host/host.js proc.onExit
  /\ i \in pty /\ pty' = pty \ {i}
  /\ UNCHANGED <<ui, exit, starts, uiVars, host, pipe, stray>>

HostExitsUnused == \* host/host.js exitWhenUnused
  /\ host = "up" /\ sock = "none" /\ pty = {} /\ pipe = <<>> /\ host' = "none"
  /\ UNCHANGED <<ui, exit, starts, uiVars, pipe, pty, stray>>

HostCrashes ==
  /\ host = "up" /\ host' = "none" /\ pty' = {} /\ pipe' = <<>>
  /\ sock' = IF sock = "open" THEN "dead" ELSE sock
  /\ UNCHANGED <<ui, keep, ending, kept, exit, starts, promise, waiters, create, byId, stray>>

NoStartsLeft == \* the end of the model, not of the app. Without it the end looks like a deadlock
  /\ ui = "off" /\ starts = MaxStarts /\ UNCHANGED vars

---------------------------------------------------------------------------
Next ==
  \/ StartApp \/ Reattach \/ CloseWindow(TRUE) \/ CloseWindow(FALSE) \/ LeaveSessions \/ QuitApp \/ CrashApp
  \/ HostOpens \/ HostFailsToOpen \/ HostLost
  \/ ChangeSetting \/ HostEndsAbandoned \/ HostHandlesMessage \/ HostExitsUnused \/ HostCrashes \/ NoStartsLeft
  \/ \E i \in Ids : StartSession(i) \/ AskForHost(i) \/ SpawnSession(i) \/ CloseSession(i) \/ ProgramExits(i)

Spec == Init /\ [][Next]_vars

---------------------------------------------------------------------------
Agents == pty \cup stray
Settled == pipe = <<>> /\ Idle \* nothing sent is still on its way

\* After the user ends all sessions, no agent is running.
EndingEndsEveryAgent == (ui = "off" /\ exit = "ended" /\ Settled) => Agents = {}

\* Unless the user chose to keep them, no agent runs on without the app, however it ended.
AgentsEndWithTheApp == (ui = "off" /\ ~keep /\ Settled) => (Agents = {} \/ ENABLED HostEndsAbandoned)

\* After the user closes the window and keeps agents running, only agents that were in its list are running.
ClosedWindowStartsNothing == (ui = "off" /\ exit = "closed" /\ Settled) => Agents \subseteq kept

\* While the window is open, every running agent is in the session list.
OpenWindowShowsEveryAgent == (ui = "open" /\ Settled) => Agents \subseteq byId

\* Not a rule. It must be broken, or the model never runs a visible agent and the rules hold for no reason.
NoAgentEverRuns == ~(ui = "open" /\ Settled /\ Agents # {} /\ Agents \subseteq byId)
=============================================================================
