<!--
SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
SPDX-License-Identifier: GPL-3.0-only
-->

# Contributing

Thanks for your interest in contributing to ReptClip!

## General PR guidelines

Please keep each PR focused on a single issue or bug fix, and try to minimize the number of files changed. Smaller, focused PRs are much easier to review and merge quickly.

When adding a new feature, document it under `docs/` (see [Documentation](#documentation) below) rather than editing `README.md` directly. Bug fixes do not need to be documented. However, if your changes make any existing docs content outdated, update it to match the current behavior.

## Reporting and fixing bugs

Found a bug? You can open a PR directly — no need to file an issue first. Please describe the bug and how to reproduce it, and keep the PR scoped to that one fix.

## Proposing new features or changes

For anything beyond a bug fix, please open an issue first to discuss the approach. Once there's agreement, go ahead and open a PR, referencing the issue.

## Documentation

The docs site is built with [Zensical](https://zensical.org) from the Markdown files in `docs/`, configured by `mkdocs.yml` (Zensical reads this file natively, no `zensical.toml` is used).

- **Preview locally:** run `zensical serve` from the project root. It reads `mkdocs.yml` and serves a live-reloading preview, at `http://localhost:8000` by default.
- **Structure:** the `nav` key in `mkdocs.yml` defines which pages exist and in what order. Add new pages there, alongside the corresponding file under `docs/`.
- **Deployment:** on every push to `main` that touches `mkdocs.yml` or `docs/**`, [`.github/workflows/docs.yml`](./.github/workflows/docs.yml) runs `zensical build --strict` and deploys the result to GitHub Pages.
- **README sync:** `README.md` is generated, not hand-written. `scripts/sync_docs_to_readme.py` reads the `nav` entries from `mkdocs.yml` in order and inserts the content of each referenced file after the `<!-- START_REPTCLIP_DOCUMENTATION -->` marker in `README.md`. Don't edit `README.md` directly — edit the file under `docs/` instead, and make sure it's listed in `mkdocs.yml`'s `nav` or the sync script will skip it.

## Setup instructions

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

## Finding your way around

| Folder             | Contents                                                                                                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/extension.ts` | Activation: registers the panel and commands                                                                                                                               |
| `src/core/`        | Logic with no `vscode` import: context generation, Read Blocks (`moreContext`), Write Blocks (`writeBlock`), ignore rules, secret scan, MCP protocol and transport (`mcp`) |
| `src/panel/`       | Everything that talks to VS Code: the webview provider, preview, Undo, project state, MCP commands (`mcp`)                                                                 |
| `webview-ui/`      | The panel's browser-side script and styles                                                                                                                                 |

Every read goes through the ignore-file guard (`core/gitignoreScanner/guard.ts`) and every write through `commitWriteBlock` (`panel/ReptClipViewProvider/apply.ts`). New features should reuse both. The MCP server is described in [docs/mcp.md](./docs/mcp.md#for-contributors).

## Producing an installable `.vsix`

1. Update the version number in `package.json`.
2. Run `npm install` to update `package-lock.json`.
3. Run the following commands:

```bash
npm run build
npx vsce package
```

## License

All contributions to ReptClip are licensed under the GNU General Public License v3.0 (`GPL-3.0-only`), the same license that covers the project.
