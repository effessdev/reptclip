<!--
SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
SPDX-License-Identifier: GPL-3.0-only
-->

# Contributing guidelines

Thanks for your interest in contributing to ReptClip!

## General PR guidelines

One topic per PR. A PR above roughly 8 files or 800 changed lines is hard to
review in one pass, so split it before asking for review. The maintainer has
asked for a split before; smaller parts merge faster and need fewer rounds.

When adding a new feature, document it under the Features section of the README
(or under Safety Features if it is a safety-related addition). Bug fixes do not
need to be added. However, if your changes make any existing README content
outdated, update it to match the current behavior.

## Reporting and fixing bugs

Found a bug? You can open a PR directly - no need to file an issue first. Please
describe the bug and how to reproduce it, and keep the PR scoped to that one fix.

## Proposing new features or changes

For anything beyond a bug fix, please open an issue first to discuss the
approach. Once there's agreement, go ahead and open a PR, referencing the issue.

## Writing a PR description

The diff is not the explanation. The first three lines answer, in order: how big
is it, what changed, what will I see.

Quote hunks instead of whole files. Every claim carries a command, a test name or
a `file:line`.

**Size** - N files, +A/-D, head `<sha>`.
**What** - the behaviour before -> after, one sentence.
**What you'll see** - a screenshot of each state (before, waiting for the
decision, after), or `Not applicable: <reason>`.

Then, in this order:

1. **Your points** (round 2 and later): one row per point from the previous
   review - the commit that answers it and the test that pins it. Write
   `untested: <why>` when there is none. Never write "done" without a receipt.
2. **Verification** and **Click-through**: commands with their output, then the
   steps, the exact text on screen and the exact file content. Paste the literal
   block to read or write, and the fixture files it expects, so the reviewer does
   not have to invent them.
3. **Decisions**: only the ones that cost a review round - chosen, rejected,
   why. Four decisions is not too many; a cap hides one that matters.
4. **How to change it yourself**: the branch is edited by hand. Name the one
   literal, the branch or the setting, and the tests that fail when it changes.
5. **Where to look**: three files, reading order, and which tests are not
   required reading.
6. **Risks and not covered**; **Follow-ups**.

Push once per review round: batch the fixes, then push. Three pushes in an hour
read as three new things to review.

A one-line change needs only Size, What and Verification; delete the rest.

## Changing a user-facing string

A string the user reads should live in one place. Today the preview hint is
duplicated in `webview-ui/main.js` (the status line and the "clear it when the
decision is over" check) and asserted as a literal in
`src/panel/webview-smoke.test.ts`, so a wording change touches all three.
Consolidating it into one constant is a separate code change. For any new such
string, add one constant and let the test assert the rendered text rather than
a second literal.

## Reviewing in the Extension Development Host

The maintainer reviews by using the extension, not by reading the diff first. A
PR is ready when he can do this without guessing:

1. Paste the block from **Click-through** and click **Execute Block**.
2. See the state the PR describes - the screenshot in the body matches.
3. Find on screen the exact text the body quotes.
4. Change a word and know which tests will fail.

If any of the four needs the code, the body is not finished yet.

# Setup instructions

```bash
npm install
npm run watch     # bundles src/extension.ts -> dist/extension.js and watches for changes
```

Then press **F5** in VS Code (or Run - Start Debugging) to launch an Extension
Development Host with ReptClip loaded. Open a folder there and use the ReptClip
panel.

Run `npm test` to run the tests.

## Producing an installable `.vsix`

1. Update the version number in `package.json`.
2. Run `npm install` to update `package-lock.json`.
3. Run the following commands:

```bash
npm run build
npx vsce package
```
