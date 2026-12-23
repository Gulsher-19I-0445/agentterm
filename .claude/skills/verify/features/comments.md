# Comments

A user comments on what the agent wrote and sends all comments back as one numbered message.

## Sub-features

- `comment-doc` comments on text selected in a markdown preview (B5).
- `comment-diff` comments on a line of a diff, on either side (D4).
- `comment-send` types the unsent comments into the session's terminal and marks them sent (B5).

## How to get to it (user POV)

- Select text in the preview, then use the `Comment` button or Ctrl+Alt+M. Type the comment and press Enter.
- In a diff, click a line's number or the button that appears beside it, or use Ctrl+Alt+M on the line with the cursor.
- `Send` in the Comments panel under the document.

## Driving it with drive.js

Use the real agents: `. .claude/skills/verify/real-agents.sh comments`.

- **Comment.** Change `docs/plan.md` in the demo repo, `drive click '#artifactList' --text plan.md`, `drive select '#mdBody p' --text 'More text'`, `drive click '#commentBtn'`, `drive type 'Say more'`, `drive press Enter`. `#comments` lists it.
- **Diff line.** Open a change, then `drive click '#diffHost .modified .line-numbers'`. Use `.original` with `--text 3` for a removed line, also in the inline view.
- **Send.** `drive click '#comments [data-act="sendComments"]'`. The terminal shows one message, `Feedback on your work:`, with every comment numbered under its quote, and the agent answers it.

## Gotchas

- A plain shell, a program without bracketed paste and an agent waiting for an answer all ask first, in a native dialog that the driver can't reach.
- A new version of the document drops the selection, not the comments.
