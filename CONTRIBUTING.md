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

## Writing a PR description

The diff is not the explanation. Start with the three-line opener, then expand
in the sections below:

**What** — the behaviour before and after, one sentence.
**Where** — `file:line` for each claim; the reading order, not the whole file.
**How to check** — copy-paste commands or UI steps and the expected output.

1. **What and why** (at most five lines): the user-visible behaviour before and after.
2. **Where to look**: a table with file -> what changed -> the test that pins it.
3. **How to verify**: copy-paste commands or UI steps, with expected output.
4. **Compatibility and risks**: the VS Code floor and behaviour not covered by tests.
5. **Follow-ups**: what was left out and why.

One topic per PR. Quote hunks instead of whole files. Every claim has a
`file:line` or a test name. UI changes carry a screenshot or a short recording.

# Setup instructions

```bash
npm install
npm run watch     # bundles src/extension.ts -> dist/extension.js and watches for changes
```

Then press **F5** in VS Code (or Run ▸ Start Debugging) to launch an Extension Development Host with ReptClip loaded. Open a folder there and use the ReptClip panel.

Run `npm test` to run the tests. CI uses Node 22; run the suite on Node 22 or
newer.

On **Node 22**, `--test-timeout=30000` bounds each **test file**, not each
individual test: a file whose tests together take longer than 30 seconds fails,
and the failure names the file. On **Node 24+** it bounds each test and a
per-test `timeout` opts out of the default. Do not rely on the ceiling for a
synchronous loop or a leftover handle: on Node 22 the parent runner may kill a
blocked child, on Node 24+ the timer lives in the same process and cannot fire,
and a ref'ed handle can hold the run on either version. For a legitimately slow
file, raise the ceiling locally with `npm test -- --test-timeout=120000`.

## Producing an installable `.vsix`

1. Update the version number in `package.json`.
2. Run `npm install` to update `package-lock.json`.
3. Run the following commands:

```bash
npm run build
npx vsce package
```
