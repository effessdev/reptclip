<!--
SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
SPDX-License-Identifier: GPL-3.0-only
-->

# Contributing to ReptClip

Thanks for your interest in contributing to ReptClip!

## General PR guidelines

Please keep each PR focused on a single issue or bug fix, and try to minimize the number of files changed. Smaller, focused PRs are much easier to review and merge quickly.

## Reporting and fixing bugs

Found a bug? You can open a PR directly — no need to file an issue first. Please describe the bug and how to reproduce it, and keep the PR scoped to that one fix.

## Proposing new features or changes

For anything beyond a bug fix, please open an issue first to discuss the approach. Once there's agreement, go ahead and open a PR, referencing the issue.

## Setup instructions

```bash
npm install
npm run watch     # bundles src/extension.ts -> dist/extension.js and watches for changes
```

Then press **F5** in VS Code (or Run ▸ Start Debugging) to launch an Extension Development Host with ReptClip loaded. Open a folder there and use the ReptClip panel.

Run `npm test` to run the tests.

### Producing an installable `.vsix`

1. Update the version number in `package.json`.
2. Run `npm install` to update `package-lock.json`.
3. Run the following commands:

```bash
npm run build
npx vsce package
```
