# Changelog

Selected highlights; dates are the tagged commits' dates. Directly linked commits are by [EffessDev](https://github.com/effessdev); PR authors are named below.

## [v9.1.0](https://github.com/effessdev/reptclip-vscode/compare/v9.0.1...e473e7cfc82b7a2c71fe51b946504af4c1659b3d) - 2026-12-30

### Added

- add play/pause button

## [v9.0.1](https://github.com/effessdev/reptclip-vscode/compare/v9.0.0...03ca5088cd1518234805e6550fc8c40b827467f0) - 2026-12-25

### Fixed

- fix MCP
- do not add suffix in connector url

## [v9.0.0](https://github.com/effessdev/reptclip-vscode/compare/v8.0.2...ed712f52747485312e7e687d3dc410d3c1235d45) - 2026-12-25

### Added

- add analytics
- add site_url so sitemap will be generated
- add auto theme
- add icon and favicon
- add mkdocs

### Fixed

- example initial context

### Docs

- add second-level headings and structure to feature docs
- Update README.md
- change accent color and update docs
- update docs
- update docs
- update readme.md
- update colors in docs
- update readme
- update readme

### Test

- remove outdated tests

### Chore

- remove v9.0.0 from changelog
- fix tests and remove TIP
- v9.0.0
- remove tip
- Merge branch 'main' of https://github.com/effessdev/reptclip-vscode
- remove paste assist recommendation
- update site name and description
- migrate to zensical
- bold before after
- update undo-redo.md
- remove panel.md
- update mkdocs.yml and index.md
- add no readme updates in REPTCLIP.md
- update index.md
- update getting started
- create docs
- create python script to sync docs to readme
- update readme initial context example and skills
- update REPTCLIP.md

## [v8.0.2](https://github.com/effessdev/reptclip-vscode/compare/v8.0.1...c4de7242e841c0a43e05f679d00b7d5443986e73) - 2026-12-23

### Chore

- update ai-instructions

## [v8.0.1](https://github.com/effessdev/reptclip-vscode/compare/v8.0.0...c722dd840aa4f24adcbf10a67bfb43640c5af56c) - 2026-12-23

### Chore

- remove grepts from comments and output

## [v8.0.0](https://github.com/effessdev/reptclip-vscode/compare/v7.0.0...2ddc8f587960a6b834441d11c85724a0b995de0d) - 2026-12-23

### Fixed

- fail a hung test by name instead of cancelling the job by @ManSio in [#52](https://github.com/effessdev/reptclip/pull/52)

### Test

- update tests

### Chore

- update ai-instructions
- update styles
- Merge branch 'main' of https://github.com/effessdev/reptclip-vscode
- remove ai instructions and file struc checkboxes

## [v7.0.0](https://github.com/effessdev/reptclip-vscode/compare/v6.1.0...026a1a87816905919f5f9b29360f4615cb7f4bb8) - 2026-12-22

### Added

- add language identifier in instructions
- use separate clipboard headers for initial context and block output
- add tip
- add tip
- add output truncaton statemetn
- initial context doesn't start with reptclip output (complete)
- initial context doesn't start with reptclip output
- add output truncation in ai instructions
- start watching automatically on clicking initial context
- add output header
- add 3 traling newlines after each output

### Fixed

- execute existing blocks immediately on start
- Treat a closed write-block preview as a cancellation, not an error, and copy a discard notice to the clipboard so the chatbot knows
- wrap clipboard calls in Promise.resolve
- fix spacing in prompt tail

### Changed

- migrate call sites and annotate remaining test aliases
- rename more context to read block
- adjust runmode values

### Docs

- update README

### Test

- update erro message and tests

### Chore

- rename diffApplier module to writeBlock
- update emoji
- apply through browser extension
- Merge branch 'main' of https://github.com/effessdev/reptclip-vscode
- upate emoji
- update preview
- update icon
- Merge branch 'main' of https://github.com/effessdev/reptclip-vscode
- update preview
- clear clipboard when a valid block is obtained
- update REPTCLIP.md
- update ai instructions
- update ai instructions
- add space between workflow
- remove missing count
- reduce level of ai instructions
- update UI
- fix tests
- remove redundant prompt section
- remove border
- update breakpoints and button widths
- move mcp to the status bar
- start button
- end with prompt
- auto apply watcher
- reduce 3 newlines to 2

### Reverted

- Revert "apply through browser extension"
- Revert "initial context doesn't start with reptclip output"

## [v6.1.0](https://github.com/effessdev/reptclip-vscode/compare/v6.0.0...acc4d9858adc8ac0ba24c129b4145471349fa350) - 2026-12-20

### Added

- add confirmation on reset access token
- add warning
- create MCP menu
- optional MCP server so AI tools can work on the project directly by @hanzlabaig-dev in [#60](https://github.com/effessdev/reptclip/pull/60)

### Fixed

- fix breakpoint value

### Changed

- MCP button
- update MCP dropdown

### Docs

- comment out Cursor app

### Chore

- change to modal
- move connect action to dropdown
- update connect prompt
- update prompt
- fix tests
- update UI for sidebar and narrow panel
- remove notification
- re-organize CSS
- update mcp button style
- fix test
- put html in .html file instead of getHtml.ts

## [v6.0.0](https://github.com/effessdev/reptclip-vscode/compare/v5.1.1...1d143353b869d8546acb11d4543b62c31bd2147e) - 2026-12-19

### Added

- store run mode and add vs code settings
- add strict, normal, and lazy modes
- create status-and-output.md
- collect content-level command failures instead of aborting the whole block

### Fixed

- fix licence identifier

### Changed

- simplify layout

### Docs

- document context detail modes in README

### Test

- update tests

### Chore

- update preview
- update ai instructions
- show turned off in project structure
- show no skills found isntead of omitting full section
- move skill-related and project structure related info to ai-instructions section
- update tip heading to workflow
- update ai instructions for mode
- document partial apply feature
- rename modes
- make mode scrollbar thinner
- update css
- dropdown to select mode
- update ai-instructions.md
- add setting to turn on fail whole block on at least one wrong command
- fix readme ai-instructions.md link
- add workflow dispatch
- split jobs
- remove templates

## [v5.1.1](https://github.com/effessdev/reptclip-vscode/compare/v5.1.0...e943e0d3db6cd0072a6ffe5d6e8b5a5635dde6f3) - 2026-12-17

### Chore

- update ai instructions and refactor ai instructions parsing

## [v5.1.0](https://github.com/effessdev/reptclip-vscode/compare/v5.0.0...6438537563965eb7c299323191b1296d7ac035dd) - 2026-12-17

### Added

- support @syntax in REPTCLIP.md

## [v5.0.0](https://github.com/effessdev/reptclip-vscode/compare/v4.3.4...6dce88349f22a3affbc6ce487832aaa2efd9853c) - 2026-12-17

### Added

- Add command to create REPTCLIP.md
- Add command to create placeholder skills

### Docs

- update README

### Chore

- update ignore warning
- remove artefact
- remove example from the skills section
- Merge branch 'main' of https://github.com/effessdev/reptclip-vscode
- Update AI instructions and project structure context sections
- replace GiffyPy link with GiffyPlus
- update preview
- resize heading image
- add icon in readme heading

## [v4.3.4](https://github.com/effessdev/reptclip-vscode/compare/v4.3.3...v4.3.4) - 2026-12-15

### Chore

- update ReptClip main icon
- update changelog-bot to v0.14.0 by @nyaomaru in [#59](https://github.com/effessdev/reptclip/pull/59)

## [v4.3.3](https://github.com/effessdev/reptclip/compare/v4.3.2...v4.3.3) - 2026-12-15

### Docs

- add grep pattern safety rule to AI instructions

## [v4.3.2](https://github.com/effessdev/reptclip/compare/v4.3.1...v4.3.2) - 2026-12-13

- Remove duplicate file-system provider stub from the provider-scope test mock

## [v4.3.1](https://github.com/effessdev/reptclip/compare/v4.3.0...v4.3.1) - 2026-12-13

- Update REAMDE

## [v4.3.0](https://github.com/effessdev/reptclip/compare/v4.2.0...v4.3.0) - 2026-12-13

### Added

- Allow editing proposed changes directly in the diff preview, then apply the live edited text instead of the original preview content
- Report files that were edited in the preview in apply summaries

### Fixed

- Close standalone temporary preview tabs automatically when a preview is applied or cancelled

### Chore

- add test coverage for preview editing and provider scope

## [v4.2.0](https://github.com/effessdev/reptclip/compare/v4.1.1...v4.2.0) - 2026-12-11

### Added

- add `ls` command to Read Blocks

### Chore

- Merge branch 'main' of https://github.com/effessdev/reptclip-vscode
- changelog-bot local setup
- update preview
- add read and write block examples in README
- show only the root files and folders when there are a lot of files
- update REPTCLIP.md
- add email to SPDX copyright headers
- remove AGENTS.md
- update CONTRIBUTING.md

## [v4.1.1](https://github.com/effessdev/reptclip/compare/v4.1.0...v4.1.1) - 2026-12-08

### Added

- add tip for ai

### Fixed

- collect nested markdown headings instead of dropping them
- don't embed full file content on outline fallback

## [v4.1.0](https://github.com/effessdev/reptclip/compare/v4.0.0...v4.1.0) - 2026-12-07

### Added

- list .agent/skills in initial context
- Add `clear` command to Write Blocks

### Docs

- update headings in README
- document the ReptClip status line feature

### Chore

- Replace grepts dependency with project-owned grep implementation
- Remove aiInstructionsLineThreshold setting
- show root dir name in project information
- update ai-instructions
- Merge branch 'main' of https://github.com/effessdev/reptclip-vscode
- make changelog audience and AI generation configurable by @nyaomaru in [#54](https://github.com/effessdev/reptclip/pull/54)
- convert settings to list instead of table

## [v4.0.0](https://github.com/effessdev/reptclip/compare/v3.2.0...v4.0.0) - 2026-12-06

- **BREAKING:** Move per-project state out of VS Code's global storage into a hidden `.reptclip` folder in the project itself (panel UI state, the last-applied fingerprint, and undo/redo checkpoint stacks), with a new `reptclip.storeProjectState` setting and an explicit "ReptClip: Initialize Project" command that creates the folder and adds it to `.gitignore`. ([source](https://github.com/effessdev/reptclip/commit/ac1afbd))
- Preview write blocks as a read-only before/after diff before applying, via a new `reptclip.previewBeforeApply` setting, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/49))
- Require a trusted workspace, bound the outline fingerprint cache, and stop retrying a language server that keeps timing out, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/41))
- Keep generated context output files inside the workspace, refusing writes that escape it via `../`, absolute paths, symlinks, or junctions, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/47))
- Clear the applied-diff fingerprint when an edit is undone, so reapplying the same block no longer warns that it was already applied, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/46))
- Add configurable custom AI instructions and a project-specific `REPTCLIP.md` file, included in the generated context and checked against the same embedding guard as any other file. ([source](https://github.com/effessdev/reptclip/commit/e9e1ba3))
- Pressing Enter in the "Files to include" / "Files to exclude" boxes now copies only the matched files instead of running full context generation. ([source](https://github.com/effessdev/reptclip/commit/779addf))
- Reorganize the panel's bottom action bar and hide the file-pattern fields by default. ([reorder](https://github.com/effessdev/reptclip/commit/673a1d4), [hide fields](https://github.com/effessdev/reptclip/commit/d6906c5))
- Change the defaults for `reptclip.confirmDestructiveOperations` and `reptclip.defaultFiles` to false. ([source](https://github.com/effessdev/reptclip/commit/73196b6))

## [v3.2.0](https://github.com/effessdev/reptclip/compare/v3.1.0...v3.2.0) - 2026-12-03

- Retry the last block when the clipboard holds ReptClip output, and accurately report when a write succeeded but its summary or bookkeeping failed, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/44))

## [v3.1.0](https://github.com/effessdev/reptclip/compare/v3.0.0...v3.1.0) - 2026-12-03

- Confirm destructive operations and refuse stale plans, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/30))
- Add a setting to disable confirmation for ordinary file moves and deletions. Ignore-file operations retain their separate confirmation. ([source](https://github.com/effessdev/reptclip/commit/636169eb6dca0c12bb7023826b6ee2b889cf18b8))
- Refuse a document edited after the buffer snapshot, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/31))
- Handle the editor’s merged symbol shape, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/39))

## [v3.0.0](https://github.com/effessdev/reptclip/compare/v2.3.1...v3.0.0) - 2026-12-03

- Warn before copying text that looks like a secret, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/33))
- Add an outline command for symbol maps, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/38))
- Support tilde fences in Execute blocks. ([source](https://github.com/effessdev/reptclip/commit/9eeb8c4f33c1a159171223b55a60ea6872c737ee))
- Accept fenced Execute blocks and match their headers without regard to case. ([source](https://github.com/effessdev/reptclip/commit/94f6e03fd9f28233f49e4c470bddd61baee38a7c))
- Move the clipboard, output file and prompt-section controls into VS Code settings. ([clipboard and output file](https://github.com/effessdev/reptclip/commit/53eaf904f2262a588e47c276d4a3e2841add321f), [prompt section](https://github.com/effessdev/reptclip/commit/9ee86284ae9a58dfcfca934786bae5dcc6edf468))
- Hide the Files to exclude field by default; a setting makes it visible. ([source](https://github.com/effessdev/reptclip/commit/8806877f9b1123697db5eddc661802798f22805a))

## [v2.3.1](https://github.com/effessdev/reptclip/compare/v2.3.0...v2.3.1) - 2026-12-01

- Harden the Execute block parser and messages, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/29))

## [v2.3.0](https://github.com/effessdev/reptclip/compare/v2.2.1...v2.3.0) - 2026-12-01

- Combine More Context and Apply Diffs into Execute. ([source](https://github.com/effessdev/reptclip/commit/0040b12e80a936158b172bbb0bef07a5e9f7a9f4))
- Copy the error to the clipboard when a block header is missing. ([source](https://github.com/effessdev/reptclip/commit/410f844))

## [v2.2.1](https://github.com/effessdev/reptclip/compare/v2.2.0...v2.2.1) - 2026-11-30

- Change the syntax for standalone move and delete operations to use separate lines. ([source](https://github.com/effessdev/reptclip/commit/9f595e82325756d03ca0e6721964729972bfbc43))

## [v2.2.0](https://github.com/effessdev/reptclip/compare/v2.1.0...v2.2.0) - 2026-11-30

- Support .reptclipignore, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/19))
- Preserve grep's hidden-file, glob and depth filters when searching in batches, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/20))
- Add an opt-in setting allowing .reptclipignore to re-include git-ignored files for reading, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/21))
- Serialize apply, undo and redo transactions, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/11))
- Prevent file contents from breaking out of Markdown fences and skip non-UTF-8 content rather than decoding it incorrectly, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/10))
- Correctly scan a workspace re-included by a nested .gitignore rule, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/14))
- Refuse writes that would land outside the intended file, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/9))
- Add a time limit for grep searches, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/15))
- Speed up Context generation with bounded parallel file reads, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/17))
- Add settings for custom AI instructions, grep batch size and search timeout. ([source](https://github.com/effessdev/reptclip/commit/4885f29ca29f04b4f0d41d462b1f86e79841c7bc))
- Show Context generation progress and prevent repeated runs when Enter is held. ([progress](https://github.com/effessdev/reptclip/commit/6ebb0cdc3cd92ce55a90fae0bd7e8acc372c300b), [repeat prevention](https://github.com/effessdev/reptclip/commit/2ad1306433391c54c1ee79ab2338749c8aa5547c))

## [v2.1.0](https://github.com/effessdev/reptclip/compare/v2.0.4...v2.1.0) - 2026-11-23

- Display a rough token count. ([source](https://github.com/effessdev/reptclip/commit/e53381107da0e219eef8af3ef071e97ef388bfe6))
- Add sidebar support. ([source](https://github.com/effessdev/reptclip/commit/334784a4e2f66e6d8cbee37157dd561733791334))
- Add a ReptClip panel icon and a setting to show or hide labels. ([icon](https://github.com/effessdev/reptclip/commit/eb404c5), [labels](https://github.com/effessdev/reptclip/commit/357911b))

## [v2.0.4](https://github.com/effessdev/reptclip/compare/v2.0.3...v2.0.4) - 2026-11-21

- Fix a Windows NTFS gitignore bypass. ([source](https://github.com/effessdev/reptclip/commit/38d79288853236663782ffb11c5f79f4de61a336))
- Ask for confirmation before touching .gitignore files. ([source](https://github.com/effessdev/reptclip/commit/19aecbbbd72d7eb029e093b58aae0d362dffe78e))
- Apply .gitignore restrictions to diff writes; the separate .env-specific write confirmation was removed. ([ignore enforcement](https://github.com/effessdev/reptclip/commit/df4c16f), [confirmation removal](https://github.com/effessdev/reptclip/commit/811aa5d))

## [v2.0.3](https://github.com/effessdev/reptclip/compare/v2.0.2...v2.0.3) - 2026-11-20

- Show whether context was copied to the clipboard or written to a file. ([source](https://github.com/effessdev/reptclip/commit/cc77c1b38d7e3e936842e996a1e3e4585aa300f8))
- Show “No files attached” in the Context status and, when enabled, the Files section. ([source](https://github.com/effessdev/reptclip/commit/cefba8f1a2ed4576f35b002a694ef09f0ff1c035))

## [v2.0.2](https://github.com/effessdev/reptclip/compare/v2.0.1...v2.0.2) - 2026-11-20

- Refresh file suggestions after workspace changes. ([source](https://github.com/effessdev/reptclip/commit/7fb8c0a384d22bb322bcda881f9a840fc7ae788c))

## [v2.0.1](https://github.com/effessdev/reptclip/compare/v2.0.0...v2.0.1) - 2026-11-20

- Rename Generate to Context. ([source](https://github.com/effessdev/reptclip/commit/e2a85c5eb9388ad08213dff1954cd5de98988c48))

## [v2.0.0](https://github.com/effessdev/reptclip/compare/v1.10.4...v2.0.0) - 2026-11-19

- Add More Context. ([source](https://github.com/effessdev/reptclip/commit/d169f3531c519ba78afce80d855c8e06c22f082e))
- Support reading a range of lines and show line counts in the project structure. ([line ranges](https://github.com/effessdev/reptclip/commit/034cb2e), [line counts](https://github.com/effessdev/reptclip/commit/818479e))
- Support renaming and deleting files. ([source](https://github.com/effessdev/reptclip/commit/1c12ac68d145421ac17e18c6d97d8d7f3bbb662a))
- Warn if a file changes on disk before undo. ([source](https://github.com/effessdev/reptclip/commit/088bcf7fced07794a9d9efa9536ea6501dd7b3a9))

## [v1.10.4](https://github.com/effessdev/reptclip/compare/v1.10.3...v1.10.4) - 2026-11-17

- Prevent wrapping in include labels. ([source](https://github.com/effessdev/reptclip/commit/55e79eb2d054639b8c38359d9fd51eabfcecba7b))

## [v1.10.3](https://github.com/effessdev/reptclip/compare/v1.10.2...v1.10.3) - 2026-11-15

- Update the bundled instructions for editing files. ([source](https://github.com/effessdev/reptclip/commit/377eed7e4628101ba933334bb121513649d76af8))

## [v1.10.2](https://github.com/effessdev/reptclip/compare/v1.10.1...v1.10.2) - 2026-11-15

- Rename the Output format section to AI instructions. ([source](https://github.com/effessdev/reptclip/commit/b0a1ee275c1a37c7a56a86140e7e0ff7bec4ad3b))

## [v1.10.1](https://github.com/effessdev/reptclip/compare/v1.10.0...v1.10.1) - 2026-11-14

No user-facing changes identified.

## [v1.10.0](https://github.com/effessdev/reptclip/compare/v1.9.0...v1.10.0) - 2026-11-14

- Match open buffers by file identity and cancel an apply if a buffer changes while the diff is being prepared; improve ignored-directory re-inclusion, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/5))

## [v1.9.0](https://github.com/effessdev/reptclip/compare/v1.8.0...v1.9.0) - 2026-11-14

- Prevent diff paths from escaping through links, protect sensitive paths, use unsaved editor buffers when matching, and warn before undo overwrites later edits, by [@ManSio](https://github.com/ManSio). ([source](https://github.com/effessdev/reptclip/pull/4))

## [v1.8.0](https://github.com/effessdev/reptclip/compare/v1.7.0...v1.8.0) - 2026-11-11

- Add settings for the default UI state of new projects. ([source](https://github.com/effessdev/reptclip/commit/8f78c2863f7405f0b0ccf1f116c073bc9471dc5e))

## [v1.7.0](https://github.com/effessdev/reptclip/compare/v1.6.0...v1.7.0) - 2026-11-11

- Add undo and redo. ([source](https://github.com/effessdev/reptclip/commit/5d39c7c57847b2c70773566e1074dc209744cc24))

## [v1.6.0](https://github.com/effessdev/reptclip/compare/v1.5.2...v1.6.0) - 2026-11-10

- Hide inputs while Files is off. ([source](https://github.com/effessdev/reptclip/commit/f6c224dfdd52dd61627cdf4dbd57d1db1e104612))

## [v1.5.2](https://github.com/effessdev/reptclip/compare/v1.5.1...v1.5.2) - 2026-11-09

- Add a Files checkbox. ([source](https://github.com/effessdev/reptclip/commit/083ecdd60c198d77e55d2d4c13bd8fdc2f9da48a))

## [v1.5.1](https://github.com/effessdev/reptclip/compare/v1.5.0...v1.5.1) - 2026-11-09

No user-facing changes identified.

## [v1.5.0](https://github.com/effessdev/reptclip/compare/v1.4.0...v1.5.0) - 2026-10-18

- Show affected files and focus the first one after applying diffs. ([source](https://github.com/effessdev/reptclip/commit/e0b1bc7ef28dab7eea2cbe836e3d11d60f43f325))
- Make More Files output only the requested files, without repeating the other context sections. ([source](https://github.com/effessdev/reptclip/commit/0fee7ee))

## [v1.4.0](https://github.com/effessdev/reptclip/compare/v1.3.0...v1.4.0) - 2026-10-16

- Add the More Files action. ([source](https://github.com/effessdev/reptclip/commit/630cb6f109b7a526d8cab5f51fc103b70bc2a2a7))
- Enforce gitignore. ([source](https://github.com/effessdev/reptclip/commit/709ccde7fcbe5a65765a2a236a01189ddca24868))

## [v1.3.0](https://github.com/effessdev/reptclip/compare/v1.2.1...v1.3.0) - 2026-09-29

- Fix configuration being lost when switching tabs. ([source](https://github.com/effessdev/reptclip/commit/4111ccd4ea6df556b27bcf314932dbf2627334d2))
- Remove the revert feature. ([source](https://github.com/effessdev/reptclip/commit/ac069d202b90c7a886c93d4bc26e558dd336c95e))

## [v1.2.1](https://github.com/effessdev/reptclip/compare/v1.2.0...v1.2.1) - 2026-09-26

- Fix the icon. ([source](https://github.com/effessdev/reptclip/commit/484377b0aa071da32adf8f7e6520d90287df92a8))

## [v1.2.0](https://github.com/effessdev/reptclip/compare/v1.1.0...v1.2.0) - 2026-09-26

- Apply diffs from the clipboard. ([source](https://github.com/effessdev/reptclip/commit/22f2210ca5c0f40f5974576e5364058cd590d867))
- Add fuzzy matching. ([source](https://github.com/effessdev/reptclip/commit/0151b6afcc09c02cd1052afef05f4302736125fe))
- Add a Restore action for the last applied diff. ([source](https://github.com/effessdev/reptclip/commit/7c4851de81949a03239efa3c21d07d05d4b1c6b6))

## [v1.1.0](https://github.com/effessdev/reptclip/compare/v1.0.0...v1.1.0) - 2026-09-24

- Highlight file patterns according to whether they match. ([source](https://github.com/effessdev/reptclip/commit/f4f4aab763f3a77289fcc40fc6c61b4096d9b275))
- Show suggestions while typing. ([source](https://github.com/effessdev/reptclip/commit/accab7bb6303660a714afda864f3f55d1081a488))

## [v1.0.0](https://github.com/effessdev/reptclip/compare/0c6c8519d9dc4c4010e62013cd22740c07fb6294...v1.0.0) - 2026-09-22

- Initial VS Code extension for copying selected project files as Markdown context. ([source](https://github.com/effessdev/reptclip/commit/1f90c1ac4fa7f7644cacf12eb0dbfeb8990dae24))
