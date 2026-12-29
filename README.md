# AgentTerm

Run several CLI coding agents in one Windows desktop app. Read their plans, review their diffs and send comments back without leaving it.

![AgentTerm with four agent sessions in the sidebar, Claude Code in the terminal, and the plan it wrote rendered beside it](docs/images/overview.png)

*A demo repository. The model's replies are scripted.*

> **Early preview, Windows only.** You run it from source. There is no installer yet. See [what works](#what-works) and [known limits](#known-limits).

## Why

AgentTerm is built around three problems with running several coding agents at once:

1. **Too many terminal windows**, and no way to tell which agent is waiting on you.
2. **Specs you can't read where they're written.** Copilot CLI produces a markdown plan, and you have to leave the terminal to read it in VS Code.
3. **Noise.** VS Code's Copilot UI shows files you aren't working on, and running several agents there is painful.

## What works

**See which agent needs you.** The sidebar shows each session as Working, Needs you, Idle, Exited or Error, with its branch and change count. You can show up to four sessions at once.

**Read plans beside the terminal.** Plans open as rendered markdown with tables, code and Mermaid diagrams, including the ones that Claude Code and Copilot CLI save outside your repo. You can edit them in place.

**Review only what this session changed.** The diff leaves out edits you made before the session started. Start a session with isolation to give it its own git worktree.

![A diff of one session's change, with a comment on an added line ready to send to the agent](docs/images/diff-comment.png)

**Send comments back.** Comment on a line of a diff or a part of a plan. The agent gets all your comments as one numbered message.

You can also:

- Resume a closed conversation
- Save launch presets, and start one from the command palette
- Group sessions inside a project
- Open a file path from terminal output with `Ctrl+click`
- See the tokens each session used
- Create a GitHub pull request and watch its checks
- Keep agents running after the app closes. This setting is off by default, so no agent spends tokens unseen

### Supported agents

Any CLI program runs in a terminal session. AgentTerm knows more about some agents than others:

| | Claude Code | Copilot CLI | Codex CLI | Gemini CLI, OpenCode, Aider |
|---|:---:|:---:|:---:|:---:|
| Terminal, diffs and comments | Yes | Yes | Yes | Yes |
| Resume a conversation | Yes | Yes | Yes | No |
| Plans saved outside the repo | Yes | Yes | No | No |
| Token usage | Yes | Yes | No | No |
| Exact status through hooks | Yes | Yes | No | No |

Without hooks, AgentTerm works out the status from what the terminal shows. The hooks are optional, and the app shows you the change to your agent's settings before it makes it.

## Try it

You need Windows, [Git](https://git-scm.com), [Node.js](https://nodejs.org) 22.12 or later, and at least one CLI coding agent.

```
git clone https://github.com/Gulsher-19I-0445/agentterm.git
cd agentterm/app
npm install
npm start
```

The first start downloads Electron, so it takes longer than the next ones.

Press `Ctrl+Shift+N` to start a session and `Ctrl+Shift+P` to see every command. The [app's README](app/README.md) lists the other shortcuts and the settings.

To create pull requests, install the [GitHub CLI](https://cli.github.com) and run `gh auth login`.

## Known limits

- There is no installer and no automatic update.
- When two agents are busy in one shared folder, AgentTerm cannot always tell who wrote a file. Both sessions then list it under "Could be from another session", and pull requests leave it out. Isolation avoids this.
- AgentTerm never deletes the worktrees it makes. Remove them with `git worktree remove`.
- An HTML file that an agent writes runs its scripts in a sandboxed preview, without network access. **Allow Network** in the output toolbar turns access on for that page. The preview does not load other local files, such as a stylesheet next to the page.
- Usage figures and plans are read from the agents' own files. An agent update can change those formats. Usage then shows "not available", and plans may stop appearing.

The [app's README](app/README.md#known-limits) has the full list.

## Roadmap

20 of 49 features are done. [`feature_map.json`](feature_map.json) holds the acceptance criteria and status of each one.

| Milestone | State | Still to build |
|---|---|---|
| M1: Daily driver | Done | |
| M2: Spec loop and persistence | Done | |
| M3: Ship and distribute | 2 of 4 done | Agents over SSH or in WSL (G2), installer and updates (G6) |
| M4: Should-haves | Hook setup (E2) partly done | Attention inbox (A3), noise filters (C3), focus mode (C2) and 15 more |

## Architecture

- **PTYs run in a separate host process.** The UI talks to it over a local socket, so agents can outlive the window.
- **Each agent has one adapter.** It holds that agent's resume command, plan folder, transcript format, hook setup and usage data.
- **Specs and diffs share one comment model** and one way to send comments to the agent.
- **A plain terminal always works.** Hooks only make the status more exact.

AgentTerm is built with Electron, node-pty, xterm.js, Monaco, marked, DOMPurify and Mermaid.

## Contributing

Bug reports are welcome in [Issues](https://github.com/Gulsher-19I-0445/agentterm/issues). To work on the code, read [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
