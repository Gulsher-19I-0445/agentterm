# Session groups

A user sorts a project's sessions into named groups, such as Implementation and Review, and collapses the ones they are not watching.

## Sub-features

- `group-edit` creates, renames and removes a group. Removing one keeps its sessions running (A12).
- `group-move` moves a session into, between and out of groups (A12).
- `group-expanded` shows each session's name, status, branch and change count (A12).
- `group-collapsed` counts the group's sessions by state (A12).
- `group-end` ends a group with its last open session. A resumed session returns to its group while that exists (A12).
- `group-kept` keeps groups after a restart when their agents keep running (A12).
- `group-worktree` lists a session started in another one's worktree under the original repo (A12).

## How to get to it (user POV)

- Hover a project, group or session in the sidebar for its buttons. Click a group to collapse or expand it.
- Run `New Group in …`, `Move Session to Group: …`, `Rename Group: …`, `Remove Group: …` or `Collapse Group: …` from the palette.

## Driving it with drive.js

Preconditions: baseline.

- **Create.** `drive session shell --isolate`, then `drive press Ctrl+Shift+P`, `drive type 'New Group in'`, `drive press Enter`, `drive type 'Implementation'`, `drive press Enter`, `drive wait '#sessionList .group' 'Implementation \(0\)'`.
- **Move.** Run `Move Session to Group` the same way and type `Impl`, then `drive wait '#sessionList .group' 'Implementation \(1\)'`. A name that no group has makes a new group.
- **Collapse.** `drive click '#sessionList .group'`, then `drive wait '#sessionList .group' '1 Idle'`.
- **Restart.** Run `Keep Agents Running` from the palette, `drive restart`, then `drive wait '#sessionList .group' 'Implementation \(1\)'`. After `End Agents When`, another `drive restart` leaves no group, and `$RUN/scratch/profile/groups.json` holds `[]`.
- **Join a worktree.** Start a second session with the first one's worktree as its folder. `drive read '#sessionList'` shows one project.

## Gotchas

- A new group is empty and stays while its project has an open session, so that it can be filled.
