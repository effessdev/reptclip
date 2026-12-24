# Safe writes

## Validation and matching

### Single-pass clipboard watcher

The watcher reads the full clipboard contents—including the `block-type` header—after detecting a new value, processing each copied block once. Contents already present when you click **Start** are ignored.

### Partial failure handling

By default (`reptclip.collectFailedCommands`), commands that fail on their own content are skipped and reported back while the remaining commands apply:

- Content failures: a `SEARCH` block with no match, a delete, move, or clear on a missing or conflicting file, or an edit after a delete.
- Safety refusals: never skipped. Paths excluded by `.gitignore` or outside the project, or confirmations you decline, cancel the entire Write Block.
- All-failed blocks: nothing is applied, and an error message states the reason.

Set `reptclip.collectFailedCommands` to `false` to restore all-or-nothing behavior, where any failing command cancels the block.

### Fuzzy `SEARCH` matching

`SEARCH` blocks try an exact match first, then fall back to tolerant matching:

- Line-ending differences (CRLF/LF)
- Trailing whitespace
- Shifted indentation
- Tabs versus spaces

A unique match is still required at every level. The number of fuzzy `SEARCH` blocks that did not match byte-for-byte is displayed.

### Ambiguous `REPLACE` separators

If the `REPLACE` half contains a `=======` line, ReptClip asks for confirmation. That line usually indicates the parser treated a second separator as the boundary and folded the intended `SEARCH` tail into the replacement. Split the block, or confirm to apply anyway.

### Duplicate-apply guard

When a copied Write Block has the same parsed `SEARCH`/`REPLACE` content as the last applied block, ReptClip prompts before re-applying. The hash is stored per project in `.reptclip/last-applied.json` (only the most recent block is kept) so the check survives VS Code restarts; with `reptclip.storeProjectState` disabled, it lasts only until the window reloads. Accepting the confirmation bypasses the guard.

## Paths that are refused

Write Blocks share the same path guards as context reads, with no override for ignored targets:

| Rule                              | Behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Gitignored files**              | Files excluded by `.gitignore` or `$GIT_DIR/info/exclude` are refused outright, including through symlinks or junctions. \vert{} \vert{} **Reserved metadata folders** \vert{} `.git` (at any depth, regardless of `.gitignore`) and `.reptclip` (including via symlinks or junctions) are always refused to protect hooks, aliases, `core.fsmonitor`, saved panel state, and the last-applied hash. \vert{} \vert{} **NTFS alternate data streams** \vert{} Aliases such as `.env::$DATA` are evaluated against `.gitignore` as the plain path (`.env`). |
| **Workspace boundaries & TOCTOU** | Paths are resolved with `fs.realpath`—including dangling links—before writing and re-checked immediately before the edit so a directory swapped for a link during a prompt cannot redirect the write.                                                                                                                                                                                                                                                                                                                                                     |
| **Hard links**                    | Editing an existing file that has another hard-link name is refused so a write cannot silently mutate aliases such as a link to `.git/config` or an ignored `.env`.                                                                                                                                                                                                                                                                                                                                                                                       |
