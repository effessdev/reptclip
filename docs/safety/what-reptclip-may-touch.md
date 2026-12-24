# What ReptClip may touch

**ReptClip only touches the files tracked by Git.** Anything your `.gitignore` files (at any depth) exclude is completely off-limits — for reading, searching, writing, creating, deleting, whatever. A `.reptclipignore` file (same syntax, works the same way) lets you exclude additional files on top of that, and a negation in it can only re-include files git does not ignore. So if anything does go wrong anyway, you can revert to the last commit.

**Only files not excluded by the supported ignore sources are ever considered.** Rules are layered the way git does: `$GIT_COMMON_DIR/info/exclude` (scoped to the repository root, including a linked worktree's common dir) first, then every `.gitignore` and `.reptclipignore` from the repository root down to each directory, with deeper files taking precedence and negation (`!pattern`) honoured per directory.

This applies even when the panel is opened on a subdirectory: the file walk itself starts from the real, symlink-resolved repository root (so a symlinked or junctioned parent still finds the repo above it), and rules are inherited from there. `core.ignorecase` is read from the repository's git config, or, if it isn't set, detected by probing the filesystem itself; symlinks are never followed during the walk, and a `.gitignore`/`.reptclipignore` that is itself a symlink is skipped, matching git's own behaviour.

- **Two git sources are deliberately not read:** `core.excludesFile` and `include.path`. A file ignored only through one of those is still considered, so don't rely on a global excludes file alone.
- **`.git` and `.reptclip` are always excluded, at any depth.** Regardless of `.gitignore` content, `.git` is always excluded — not just a top-level `.git` folder, but a nested one too (e.g. inside a submodule). ReptClip's own `.reptclip` state folder is treated the same way: it is never listed, searched, attached or read into the context, at any depth, and no ignore file can re-include it.
- **`.gitignore` (or `.reptclipignore`) is a noise filter, not a secret filter.** A `.env` or key file that isn't listed there is embedded verbatim and ends up in the chatbot and on the clipboard. Keep secrets ignored, or name them in **Files to exclude**.

Opening the panel on a folder that git itself ignores gives an empty file list, since git wouldn't track files there either — unless the override is on and a `.reptclipignore` negation re-includes it.
