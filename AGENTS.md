Keep modules independently testable. Isolate each part so small AI agents can edit them without loading the entire codebase.

## Reporting a change: what, where, how

Every report, PR body, issue and review reply starts with three lines, because
the maintainer reviews large diffs through chat:

- **What** - the behaviour before -> after, one sentence.
- **Where** - `file:line` for each claim; the reading order, not the whole file.
- **How to check** - copy-paste commands (or UI steps) and the expected output.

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
