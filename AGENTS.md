Keep modules independently testable. Isolate each part so small AI agents can edit them without loading the entire codebase.

## Reporting a change: what, where, how (issues, chat, review replies)

Every issue, chat reply and review reply starts with three lines, because the
maintainer reviews large diffs through chat:

- **What** - the behaviour before -> after, one sentence.
- **Where** - `file:line` for each claim; the reading order, not the whole file.
- **How to check** - copy-paste commands (or UI steps) and the expected output.

A PR body starts with **Size / What / What you'll see** instead, and the rest
of its shape is in `CONTRIBUTING.md`.

Rules:

- Quote the hunk, never the file. No full diffs, logs or file dumps in chat;
  link to the PR files tab or name the test.
- Every "works / fails / confirmed" carries a command, a test name or a
  `file:line`. Untested behaviour is marked `untested` in the text.
- The durable text lives in the PR/issue body and is edited there; chat is
  transient.
- Split unrelated changes; a reviewer must read the PR in one pass.
- Host-dependent behaviour names the VS Code version and the host it was
  checked on.

## Shape of a PR

The maintainer reviews by using the extension in the Extension Development Host,
not by reading the diff first. Write for that.

- Size first: above 8 files or ~800 changed lines, split before review.
- Click-first: the body answers "what will I see" before "what did I change".
- Decisions: the ones that cost a review round, with the rejected alternative.
- Receipts: no "done" without a commit and a pinning test, or `untested: <why>`.
- One push per review round; batch the fixes instead of three notifications.
- A user-facing string is one literal; the test asserts the rendered text.
- Never leave an awaited promise without a decision path: a hung test holds the
  run and hides which change broke it.

