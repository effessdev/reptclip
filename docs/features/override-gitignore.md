# Opt-in: letting .reptclipignore reclaim git-ignored files

## Enabling the override

`reptclip.overrideGitignore` (per folder, off by default) makes a `.reptclipignore` negation (`!`) win over `.gitignore` at the same or a deeper directory, so a local config or a build artifact can be pulled into the context without editing `.gitignore`.

## Git limits

The usual git limits still apply:

- A negation cannot reach inside an excluded directory (`secrets/` plus `!secrets/public.txt` stays excluded; re-include the directory itself first, the way git's `/*`, `!/foo`, `/foo/*` recipe does).
- A deeper `.gitignore` still beats a shallower negation.
- The application file keeps the last word: enabling the override never lets a `.gitignore` negation un-hide something `.reptclipignore` excludes — the setting only works in the other direction, from the application file to git.
- A line that is only `!` is not a rule in either file, matching git (the `ignore` parser would otherwise treat it as "negate everything"). A line that starts with a space (` !`) is a pattern for a file whose name starts that way and is kept.

## Caveats

Two caveats:

- The setting is declared per folder, but the reads use the workspace configuration without a resource URI (the same way the extension's other settings are read), so in a multi-root window every folder uses the first folder's value.
- The override is read-only. It changes what "Context" and `block-type: read` blocks may read; an Write Block still cannot write a file the repository ignores.
