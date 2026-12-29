# Pull request

A user turns a session's work into a GitHub pull request, and watches its checks in the sidebar.

## Sub-features

- `pr-draft` proposes a title, description and base branch, which the user can edit (D3).
- `pr-create` commits the listed files, pushes the branch and opens the pull request (D3).
- `pr-checks` shows how many checks failed, run or passed under the session (D3).

## How to get to it (user POV)

- `Create Pull Request…` in the palette, for a session on a branch other than the base.
- The row under the session opens the pull request in the browser. So does `Open Pull Request in Browser` in the palette.

## Driving it with drive.js

Never use a real repo or the real `gh`: creating a pull request publishes it. Launch with the stand-in from `poc/test/fake-gh.js`:

```bash
GH=$(mktemp -d); echo '[{"name":"build","bucket":"pending"}]' > "$GH/checks.json"
eval "$(node -e 'const e={PATH:process.env.PATH};require("./poc/test/fake-gh").install(process.argv[1],e);for(const k of ["FAKE_GH_DIR","NODE_OPTIONS"])console.log(`export ${k}=${JSON.stringify(e[k])}`)' "$(cygpath -m "$GH")")"
export PATH="$GH:$PATH"
drive launch
```

- **Give the demo repo a remote.** In a shell session: `git init --bare ../remote.git`, `git remote add origin` with its full path, then `git push origin main`.
- **Create.** `drive session shell --isolate`, write a file, wait for it in `#changeList`, then run the command from the palette. Edit `#prTitle` and click `#prCreateBtn`.
- **Check.** `drive wait '#sessionList' '#7'`. `$GH/created.json` holds what `gh` was given, and `git log` in the remote shows the commit.

## Gotchas

- Checks are read every 30 seconds, and every 2 minutes once all have finished.
- A relative remote path does not work from a worktree.
- In a shared folder the dialog commits only the session's own files. It names the ones it leaves out because they could be from another session.
