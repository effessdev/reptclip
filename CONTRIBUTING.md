<!--
SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
SPDX-License-Identifier: GPL-3.0-only
-->

# Contributing guidelines

Thanks for your interest in contributing to ReptClip!

## General PR guidelines

Please keep each PR focused on a single issue or bug fix, and try to minimize the number of files changed. Smaller, focused PRs are much easier to review and merge quickly.

When adding a new feature, document it under the Features section of the README (or under Safety Features if it is a safety-related addition). Bug fixes do not need to be added. However, if your changes make any existing README content outdated, update it to match the current behavior.

## Reporting and fixing bugs

Found a bug? You can open a PR directly — no need to file an issue first. Please describe the bug and how to reproduce it, and keep the PR scoped to that one fix.

## Proposing new features or changes

For anything beyond a bug fix, please open an issue first to discuss the approach. Once there's agreement, go ahead and open a PR, referencing the issue.

# Setup instructions

```bash
npm install
npm run watch     # bundles src/extension.ts -> dist/extension.js and watches for changes
```

Then press **F5** in VS Code (or Run ▸ Start Debugging) to launch an Extension Development Host with ReptClip loaded. Open a folder there and use the ReptClip panel.

Run `npm test` to run the tests.

## Updating the changelog

After the workflow is on the default branch, open **Actions → Update changelog → Run workflow**, select `main`, and enter an existing release tag (for example `v3.2.0`) and its version without `v` (for example `3.2.0`). Leave **Preview without creating a pull request** enabled and inspect the generated changelog in the preview job log. Disable it and run again to open a `CHANGELOG.md` update PR against `main`. Review and correct the generated entries against the commits and release evidence before merging; vague commit messages may yield vague or misleading entries. The workflow uses deterministic output and requires no AI key.

Each run generates one release section, using the preceding reachable version tag as the start of its range; it does not backfill every tag at once. For historical entries, preview and review each tag separately, starting with the oldest wanted version and incorporating each reviewed update before generating the next. The first release without a preceding version tag uses the repository's first commit as the range start. Check the range and resulting ordering before merging.

Creating PRs requires Actions to be allowed to create pull requests in repository or organization settings. The workflow's token needs contents and pull-requests write permissions for the PR job; branch protection or organization policy may impose additional restrictions. No settings are changed by this workflow.

## Producing an installable `.vsix`

1. Update the version number in `package.json`.
2. Run `npm install` to update `package-lock.json`.
3. Run the following commands:

```bash
npm run build
npx vsce package
```
