// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as fs from "fs/promises";
import * as path from "path";
import {
  createEmbeddingGuard,
  collectNonIgnoredFiles,
} from "../gitignoreScanner";
import { countFileLines, countLines, readFileSafe } from "../files/fileGuards";
import { mapLimit } from "../util/mapLimit";
import { fencedSection } from "../context/fence";
import { estimateTokens } from "../tokens/tokenEstimator";
import {
  DEFAULT_GREP_BATCH_BYTES,
  DEFAULT_GREP_TIMEOUT_MS,
  runGrep,
} from "./grep";
import { parseMoreContextCommands } from "./parser";
import { rememberOutlineHash } from "./outlineHashes";
import {
  DEFAULT_OUTLINE_TIMEOUT_MS,
  MAX_OUTLINE_TIMEOUTS,
  OUTLINE_FALLBACK_NOTE,
  OUTLINE_TIMEOUT,
  STALE_OUTLINE_NOTE,
  formatOutline,
  outOfRangeNote,
  outlineHash,
  withOutlineTimeout,
} from "./outline";
import type {
  MoreContextCommand,
  MoreContextOptions,
  MoreContextResult,
  OutlineSymbol,
  ValidatedCommand,
} from "./types";
import { validateCommands } from "./validation";
import { outputWritePolicy } from "../context/outputWriter";

/**
 * "More Context": the clipboard holds commands, one per line.
 * `cat <path>` embeds a file through the same guard/read pipeline as
 * "Context"; `outline <path>` embeds that file's symbol map instead of its
 * body, falling back to the body when no map is available;
 * `grep <flags> <pattern> [paths...]` searches the project with grepts
 * (in-process, no subprocess); `read-lines <path> <start_line> [end_line]`
 * embeds a 1-indexed, inclusive slice of a file through that same pipeline,
 * clamping `end_line` to the file's last line (or defaulting it to the last
 * line when omitted). Each command becomes one Markdown section headed by the
 * file path (cat) or the command line itself (outline, grep, read-lines).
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

/**
 * Adds a one-line blockquote between the heading and the fenced body. Used for
 * the two things a reader has to know before trusting the section: the map was
 * unavailable, or the line numbers in it may have moved.
 */
function withNote(section: string, note: string | undefined): string {
  if (!note) {
    return section;
  }
  const [heading, ...rest] = section.split("\n\n");
  return [heading, `> ${note}`, ...rest].join("\n\n");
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
  outlineHashes?: Map<string, string>,
): Promise<string> {
  const { content, wasRead } = await readEmbeddedContent(command.absPath);
  const body =
    command.kind === "readLines" && wasRead
      ? sliceLines(content, command.startLine, command.endLine)
      : content;
  const heading = command.kind === "cat" ? command.relPath : command.line;
  // Only `read-lines` depends on the map's line numbers: a later `cat` carries
  // the whole file, so a moved line cannot mislead it.
  const outlined =
    command.kind === "readLines" && wasRead && outlineHashes !== undefined
      ? outlineHashes.get(command.absPath)
      : undefined;
  const stale =
    outlined !== undefined && outlined !== outlineHash(content)
      ? STALE_OUTLINE_NOTE
      : undefined;
  // A map lets an out-of-range read through so the stale note above can fire
  // (the file may have shrunk below the promised line). When the map is *not*
  // stale, the same empty slice would be silent, so say what happened.
  let note = stale;
  if (note === undefined && command.kind === "readLines" && wasRead) {
    const totalLines = countLines(content);
    if (command.startLine > totalLines) {
      note = outOfRangeNote(totalLines);
    }
  }
  // File content is embedded verbatim, like `buildMarkdown` does: trailing
  // spaces and newlines are part of the file, not decoration to trim.
  return withNote(fencedSection(heading, body, false), note);
}

/** How many line counts `ls` computes concurrently. */
const LS_COUNT_CONCURRENCY = 32;

/**
 * `ls [-R] [path]`: the un-ignored files under a directory, taken from the
 * same walker as the project-info listing, so ignore rules, hidden folders and
 * symlinks are handled exactly as they are everywhere else.
 *
 * Without `-R`, each file directly inside the directory is `path (lines)` and
 * each subfolder is `path/ (fileCount)`, in the order the walker found them.
 * With `-R`, the output is a flat list of every file below, `path (lines)`;
 * folders are not listed. Binary and oversized files carry no line count.
 */
async function renderLsCommand(
  rootDir: string,
  command: Extract<ValidatedCommand, { kind: "ls" }>,
  getFiles: () => Promise<string[]>,
): Promise<string> {
  const rootReal = await fs
    .realpath(rootDir)
    .catch(() => path.resolve(rootDir));
  const dirReal = await fs
    .realpath(command.absPath)
    .catch(() => command.absPath);
  const rel = path.relative(rootReal, dirReal).split(path.sep).join("/");
  const prefix = rel === "" ? "" : `${rel}/`;

  const files = (await getFiles()).filter((file) => file.startsWith(prefix));
  const listed = command.recursive
    ? files
    : files.filter((file) => !file.slice(prefix.length).includes("/"));

  const lineCounts = new Map<string, number | undefined>();
  await mapLimit(listed, LS_COUNT_CONCURRENCY, async (file) => {
    lineCounts.set(
      file,
      await countFileLines(path.join(rootReal, ...file.split("/"))),
    );
  });
  const withCount = (file: string): string => {
    const count = lineCounts.get(file);
    return count === undefined ? file : `${file} (${count})`;
  };

  let lines: string[];
  if (command.recursive) {
    lines = listed.map(withCount);
  } else {
    const order: string[] = [];
    const folderCounts = new Map<string, number>();
    for (const file of files) {
      const rest = file.slice(prefix.length);
      const slash = rest.indexOf("/");
      if (slash === -1) {
        order.push(file);
        continue;
      }
      const folder = `${prefix}${rest.slice(0, slash)}/`;
      if (!folderCounts.has(folder)) {
        order.push(folder);
      }
      folderCounts.set(folder, (folderCounts.get(folder) ?? 0) + 1);
    }
    lines = order.map((entry) =>
      entry.endsWith("/")
        ? `${entry} (${folderCounts.get(entry)})`
        : withCount(entry),
    );
  }

  const body = lines.length > 0 ? lines.join("\n") : "[No files here]";
  return fencedSection(command.line, body);
}

/**
 * Per-block provider health. A block of N `outline` commands against a server
 * that never answers would otherwise wait N timeouts; after a few consecutive
 * ones the provider is treated as unavailable for the rest of the block and
 * the remaining files fall back to text.
 */
interface OutlineBreaker {
  timeouts: number;
  open: boolean;
}

/**
 * `outline`: the file's symbol map, or its full text when no map is available.
 * A missing language server is not an error — the reader still gets something
 * correct to work with, and the note above the fence says which one it got.
 * The map's hash is remembered so a later `read-lines` can tell the reader when
 * the file moved underneath it.
 */
async function renderOutlineCommand(
  command: Extract<ValidatedCommand, { kind: "outline" }>,
  options: MoreContextOptions,
  outlineHashes: Map<string, string> | undefined,
  outlinedPaths: string[],
  breaker: OutlineBreaker = { timeouts: 0, open: false },
): Promise<string> {
  const { content, wasRead } = await readEmbeddedContent(command.absPath);
  if (!wasRead) {
    // Binary, oversized or not UTF-8: the same placeholder `cat` shows. There
    // is no body to fall back to, so the "full file follows" note would lie.
    return fencedSection(command.line, content, false);
  }

  let body = "";
  let hash: string | undefined;
  if (options.outlineProvider && !breaker.open) {
    const timeoutMs = options.outlineTimeoutMs ?? DEFAULT_OUTLINE_TIMEOUT_MS;
    const started = performance.now();
    let timedOut = false;
    try {
      const result = await withOutlineTimeout(
        options.outlineProvider(command.absPath),
        timeoutMs,
      );
      if (result === OUTLINE_TIMEOUT) {
        timedOut = true;
      } else if (result) {
        body = formatOutline(result.symbols);
        // The provider's own hash covers the text it took the symbols from
        // (the editor buffer, which may hold unsaved edits); without it, the
        // map is assumed to describe the bytes read here.
        hash = result.hash;
      }
    } catch {
      // A language server that throws, or hands back something unrenderable,
      // is a missing map for this file. A throw after the deadline still
      // counts as a dead server through the elapsed-time check below.
      body = "";
    }
    // A caller-side timeout can be slower than the provider's own cap (the
    // panel answers `undefined` at its limit), so elapsed time is the signal
    // that the server, not the file, is the problem. A rendered map is a
    // success regardless of elapsed time: the provider call runs before the
    // race starts, so synchronous work would otherwise punish a healthy server.
    const slow = performance.now() - started >= timeoutMs;
    if (body) {
      breaker.timeouts = 0;
    } else if (timedOut || slow) {
      breaker.timeouts += 1;
      if (
        breaker.timeouts >=
        (options.outlineTimeoutBudget ?? MAX_OUTLINE_TIMEOUTS)
      ) {
        breaker.open = true;
      }
    } else {
      breaker.timeouts = 0;
    }
  }
  if (!body) {
    return `## ${command.line}\n\n> ${OUTLINE_FALLBACK_NOTE}`;
  }

  if (outlineHashes) {
    // Order matters: a file outlined again must move to the young end of the
    // staged copy, or the commit below evicts the wrong entry. The budget is
    // applied to the shared map when this batch commits.
    outlineHashes.delete(command.absPath);
    outlineHashes.set(command.absPath, hash ?? outlineHash(content));
    outlinedPaths.push(command.absPath);
  }
  return fencedSection(command.line, body);
}

// -----------------------------------------------------------------------------
// Public entry point
// -----------------------------------------------------------------------------

/**
 * How "the same file" is decided for the attachment count. `relPath` keeps the
 * spelling the reader typed; `absPath` is already canonical: `validateFilePath`
 * takes the embedding guard's `resolved.absPath`, which is a realpath, so
 * `./a.ts`, `a.ts`, `A.ts` on a case-insensitive volume and a junction alias
 * all arrive as one string. No platform-specific fold is needed here.
 */
function attachmentKey(absPath: string): string {
  return absPath;
}

/**
 * Executes a validated command list in order. Only the listed files and
 * search output are embedded — no project info, AI instructions, or
 * prompt scaffolding — so the supplement pastes cleanly onto existing context.
 */
export async function moreContext(
  rootDir: string,
  commandText: string,
  options: MoreContextOptions = {},
): Promise<MoreContextResult> {
  const commands = parseMoreContextCommands(commandText);
  if (commands.length === 0) {
    throw new Error("No read commands found in the clipboard.");
  }
  return runReadCommands(rootDir, commands, options);
}

/**
 * `moreContext` for commands that are already parsed. MCP tools use this so
 * their arguments never go through the text parser.
 */
export async function runReadCommands(
  rootDir: string,
  commands: MoreContextCommand[],
  options: MoreContextOptions = {},
): Promise<MoreContextResult> {
  // Outline hashes are staged, not written straight through: a batch that
  // fails half-way never reaches the model, so remembering what it outlined
  // would make a later `read-lines` compare against a map nobody received.
  // Only the paths this batch actually outlined are committed, in the order
  // they were outlined; an untouched snapshot entry is never re-committed, so
  // a concurrent call's newer hash survives.
  const stagedHashes = options.outlineHashes
    ? new Map(options.outlineHashes)
    : undefined;
  const outlinedPaths: string[] = [];

  // Validate the complete batch before reading files or running searches.
  const validated = await validateCommands(
    rootDir,
    commands,
    {
      overrideGitignore: options.overrideGitignore,
    },
    stagedHashes,
  );
  const guard = createEmbeddingGuard(rootDir, {
    overrideGitignore: options.overrideGitignore,
  });
  const sections: string[] = [];
  // Keyed by the resolved path: two spellings of one file (`./a.ts`, `A.ts`
  // on Windows) are one attachment, and the reader is told how many files it
  // got, not how many sections.
  const attachedFiles = new Map<string, string>();
  let searchCount = 0;
  let searchResultCount = 0;
  // Shared by every outline in this block: a server that stopped answering
  // is not retried for each remaining file.
  const outlineBreaker: OutlineBreaker = { timeouts: 0, open: false };

  // Computed at most once per call, since several grep commands can search
  // overlapping directories.
  let nonIgnoredFiles: Promise<string[]> | undefined;
  const getNonIgnoredFiles = () =>
    (nonIgnoredFiles ??= collectNonIgnoredFiles(rootDir, {
      overrideGitignore: options.overrideGitignore,
    }));

  for (const command of validated) {
    if (command.kind === "outline") {
      sections.push(
        await renderOutlineCommand(
          command,
          options,
          stagedHashes,
          outlinedPaths,
          outlineBreaker,
        ),
      );
      attachedFiles.set(attachmentKey(command.absPath), command.relPath);
      continue;
    }
    if (command.kind === "ls") {
      sections.push(
        await renderLsCommand(rootDir, command, getNonIgnoredFiles),
      );
      continue;
    }
    if (command.kind !== "grep") {
      sections.push(await renderFileCommand(command, stagedHashes));
      attachedFiles.set(attachmentKey(command.absPath), command.relPath);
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

  // Every command rendered: the maps in this batch are the ones the reader
  // actually receives. Only the paths this batch outlined are committed, in
  // the order they were outlined: an unchanged re-outline still refreshes its
  // age, and an entry this call never touched is not re-committed over a
  // concurrent call's newer hash.
  if (stagedHashes && options.outlineHashes) {
    for (const absPath of outlinedPaths) {
      const value = stagedHashes.get(absPath);
      if (value !== undefined) {
        // The bound and the young-end order live in one helper; applying it
        // here keeps the batch atomic (nothing is committed on failure).
        rememberOutlineHash(options.outlineHashes, absPath, value);
      }
    }
  }

  return {
    markdown,
    allFiles: [],
    attachedFiles: [...attachedFiles.values()],
    commandCount: validated.length,
    searchCount,
    searchResultCount,
    tokenCount: estimateTokens(markdown),
  };
}
