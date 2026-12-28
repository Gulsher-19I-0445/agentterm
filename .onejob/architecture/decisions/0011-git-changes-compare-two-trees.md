# Git changes are found by comparing two private trees
status: accepted
basis: stated
governs: poc/lib/changes.js, poc/lib/git.js
date: 2026-12-22

Source: specs/decisions.md, 2026-12-22, "Git changes are found by comparing two trees written with a temporary index and object store".

Rejected: `git stash create`. It missed files staged later, failed during merge conflicts, and wrote to the user's repo.

Follows from it: git commands that write must run with the tracker's `GIT_INDEX_FILE` and `GIT_OBJECT_DIRECTORY`. Files that are locked or over 2 MB are compared by size and time instead.
