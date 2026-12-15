# Updating CHANGELOG

Local changelog generation uses `@nyaomaru/changelog-bot` with inline version
heading links and without a separate Full Changelog footer:

```json
"changelog": "changelog-bot --no-ai --output file --heading-link-style inline --no-full-changelog"
```

## Before creating a release tag

Generate notes against the current commit before the tag exists:

```bash
npm run changelog -- --release-tag HEAD --release-name 4.3.4
```

On Windows, `changelog.bat` asks for the release number (without `v`) and runs
the same HEAD-based command.

## For an existing release tag

When the tag already exists locally, generate against that tag:

```bash
npm run changelog -- --release-tag v4.3.4
```

## Release comparison links

- The version heading is a clickable comparison link (`--heading-link-style inline`).
- The separate Full Changelog line is omitted (`--no-full-changelog`).
- Individual PR and commit links in the release notes are unchanged by
  `--no-full-changelog`.
- For an explicit `--release-tag vX.Y.Z`, that tag must already exist locally.
- For `--release-tag HEAD`, changelog-bot uses a matching local version tag only
  when that tag resolves to the selected HEAD commit. Otherwise it uses the
  captured commit SHA. Future tag names are not substituted before the tag
  exists.
- The commit or tag used in a comparison URL must be available on GitHub for
  that URL to work.
- Unreleased comparison links still end at moving HEAD.

## Repository identity

changelog-bot resolves `owner/repo` in this order:

1. `REPO_FULL_NAME`
2. `GITHUB_REPOSITORY`
3. The local Git `origin` remote

In a fork checkout, `origin` usually points at the fork, so comparison URLs can
target the wrong repository. Set an explicit override before generating notes
for `effessdev/reptclip`:

```bash
# bash or zsh
REPO_FULL_NAME=effessdev/reptclip npm run changelog -- --release-tag HEAD --release-name 4.3.4
```

```bat
:: cmd
set REPO_FULL_NAME=effessdev/reptclip
npm run changelog -- --release-tag HEAD --release-name 4.3.4
```

```powershell
# PowerShell
$env:REPO_FULL_NAME = "effessdev/reptclip"
npm run changelog -- --release-tag HEAD --release-name 4.3.4
```

Confirm the repository identity before writing `CHANGELOG.md`. Do not leave
generated comparison links pointing at a contributor fork.
