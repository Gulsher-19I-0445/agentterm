# Workspaces

A user works on several projects and switches between them without losing the layout.

## Sub-features

- `workspace-groups` lists sessions under their repo or folder (A7).
- `workspace-switch` brings back a project's panes, active session and open outputs (A7).

## How to get to it (user POV)

- Click a project's name in the sidebar, or run `Go to Project: <name>` from the palette.

## Driving it with drive.js

- **Two projects.** Create `other` beside the demo repo from Bash. `drive session shell`, then `drive press Ctrl+Shift+N`, pick an agent, `drive fill '#folderInput' '<path of other>'`, `drive click '#startBtn'`.
- **Switch.** `drive press Ctrl+Shift+P`, `drive type 'Split Side'`, `drive press Enter`, then `drive click '#sessionList .project' --text 'demo repo'` and back. The split belongs to one project only.
