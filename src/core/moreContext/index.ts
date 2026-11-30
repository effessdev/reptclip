// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import {
  createEmbeddingGuard,
  collectNonIgnoredFiles,
} from "../gitignoreScanner";
import { readFileSafe } from "../files/fileGuards";
import { fencedSection } from "../context/fence";
import { estimateTokens } from "../tokens/tokenEstimator";
import {
  DEFAULT_GREP_BATCH_BYTES,
  DEFAULT_GREP_TIMEOUT_MS,
  runGrep,
} from "./grep";
import { parseMoreContextCommands } from "./parser";
import type {
  MoreContextOptions,
  MoreContextResult,
  ValidatedCommand,
} from "./types";
import { validateCommands } from "./validation";

/**
 * "More Context": the clipboard holds commands, one per line.
 * `cat <path>` embeds a file through the same guard/read pipeline as
 * "Context"; `grep <flags> <pattern> [paths...]` searches the project with
 * grepts (in-process, no subprocess); `read-lines <path> <start_line>
 * [end_line]` embeds a 1-indexed, inclusive slice of a file through that
 * same pipeline, clamping `end_line` to the file's last line (or defaulting
 * it to the last line when omitted). Each command becomes one Markdown
 * section headed by the file path (cat) or the command line itself (grep,
 * read-lines).
 */

// -----------------------------------------------------------------------------
// Public re-exports
// -----------------------------------------------------------------------------

export type {
  GrepRequest,
  MoreContextCommand,
  MoreContextOptions,
  MoreContextResult,
} from "./types";

export { hasNestedQuantifier } from "./nestedQuantifier";
export { parseMoreContextCommands } from "./parser";
export { DEFAULT_GREP_BATCH_BYTES, DEFAULT_GREP_TIMEOUT_MS } from "./grep";

// -----------------------------------------------------------------------------
// Output formatting and file-reading helpers
// -----------------------------------------------------------------------------

/**
 * Slices a 1-indexed, inclusive line range out of a file's content. Line
 * counting matches `countFileLines`: a trailing newline does not count as
 * an extra blank line. `endLine` is clamped to the file's last line (or
 * defaults to it when omitted), so a range that runs past the end of the
 * file simply stops there.
 */
function sliceLines(
  content: string,
  startLine: number,
  endLine: number | undefined,
): string {
  const lines = content.split(/\r\n|\r|\n/);
  if (
    lines.length > 0 &&
    lines[lines.length - 1] === "" &&
    /(?:\r\n|\r|\n)$/.test(content)
  ) {
    lines.pop();
  }
  const end =
    endLine === undefined ? lines.length : Math.min(endLine, lines.length);
  return lines.slice(startLine - 1, end).join("\n");
}

/** One Markdown section; the fence grows past any backtick run in the body. */
function renderSection(heading: string, body: string): string {
  return fencedSection(heading, body);
}

/** Read a file using the same safe-read behaviour as the Context command. */
async function readEmbeddedContent(
  absPath: string,
): Promise<{ content: string; wasRead: boolean }> {
  const result = await readFileSafe(absPath).catch(() => undefined);
  if (result === undefined)
    return { content: "[File not found]", wasRead: false };
  if (result.skipped) return { content: `[${result.reason}]`, wasRead: false };
  return { content: result.content ?? "", wasRead: true };
}

async function renderFileCommand(
  command: Extract<ValidatedCommand, { kind: "cat" | "readLines" }>,
): Promise<string> {
  const { content, wasRead } = await readEmbeddedContent(command.absPath);
  const body =
    command.kind === "readLines" && wasRead
      ? sliceLines(content, command.startLine, command.endLine)
      : content;
  const heading = command.kind === "cat" ? command.relPath : command.line;
  // File content is embedded verbatim, like `buildMarkdown` does: trailing
  // spaces and newlines are part of the file, not decoration to trim.
  return fencedSection(heading, body, false);
}

// -----------------------------------------------------------------------------
// Public entry point
// -----------------------------------------------------------------------------

/**
 * Executes a validated command list in order. Only the listed files and
 * search output are embedded — no project structure, AI instructions, or
 * prompt scaffolding — so the supplement pastes cleanly onto existing context.
 */
export async function moreContext(
  rootDir: string,
  commandText: string,
  options: MoreContextOptions = {},
): Promise<MoreContextResult> {
  const commands = parseMoreContextCommands(commandText);
  if (commands.length === 0) {
    throw new Error("No cat/grep commands found in the clipboard.");
  }

  // Validate the complete batch before reading files or running searches.
  const validated = await validateCommands(rootDir, commands, {
    overrideGitignore: options.overrideGitignore,
  });
  const guard = createEmbeddingGuard(rootDir, {
    overrideGitignore: options.overrideGitignore,
  });
  const sections: string[] = [];
  const attachedFiles: string[] = [];
  let searchCount = 0;
  let searchResultCount = 0;

  // Computed at most once per call, since several grep commands can search
  // overlapping directories.
  let nonIgnoredFiles: Promise<string[]> | undefined;
  const getNonIgnoredFiles = () =>
    (nonIgnoredFiles ??= collectNonIgnoredFiles(rootDir, {
      overrideGitignore: options.overrideGitignore,
    }));

  for (const command of validated) {
    if (command.kind !== "grep") {
      sections.push(await renderFileCommand(command));
      attachedFiles.push(command.relPath);
      continue;
    }

    const result = await runGrep(
      rootDir,
      command.request,
      command.absPaths,
      guard,
      getNonIgnoredFiles,
      command.line,
      {
        timeoutMs: options.grepTimeoutMs ?? DEFAULT_GREP_TIMEOUT_MS,
        batchBytes: options.grepBatchBytes ?? DEFAULT_GREP_BATCH_BYTES,
        onProgress: options.onSearchProgress,
        confirmContinue: options.confirmContinueSearch,
      },
    );
    sections.push(renderSection(command.line, result.output));
    searchCount++;
    searchResultCount += result.resultCount;
  }

  const markdown = sections.join("\n\n") + (sections.length > 0 ? "\n" : "");

  return {
    markdown,
    allFiles: [],
    attachedFiles,
    commandCount: validated.length,
    searchCount,
    searchResultCount,
    tokenCount: estimateTokens(markdown),
  };
}
