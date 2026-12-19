// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import { DEFAULT_RUN_MODE, type RunMode } from "./runMode";

import * as path from "path";
import * as fs from "fs/promises";
import {
  collectNonIgnoredFiles,
  createEmbeddingGuard,
} from "../gitignoreScanner";
import type { ScannerOptions } from "../gitignoreScanner";
import { selectFiles } from "../files/patternMatcher";
import { tokenize } from "../tokens/tokenizer";
import { readFileSafe, countFileLines, countLines } from "../files/fileGuards";
import { mapLimit } from "../util/mapLimit";
import { loadProjectInstructions } from "./projectInstructions";
import { loadSkills } from "./skills";
import type { SkillInfo } from "./skills";

/** How many files the "Context" click may have open at once. */
const READ_CONCURRENCY = 32;
import { buildMarkdown } from "./markdownBuilder";
import { estimateTokens } from "../tokens/tokenEstimator";
import { GenerateResult, UiState } from "../types";

/**
 * Wraps a raw progress callback so it only fires when the percent-complete
 * value actually changes, rather than once per file — the same granularity
 * "More Context" already reports its search progress at.
 */
function throttledPercent(
  total: number,
  onProgress: (percent: number) => void,
): (done: number) => void {
  let lastPercent = -1;
  return (done: number) => {
    if (total === 0) {
      return;
    }
    const percent = Math.floor((done / total) * 100);
    if (percent !== lastPercent) {
      lastPercent = percent;
      onProgress(percent);
    }
  };
}

export async function generateContext(
  rootDir: string,
  state: UiState,
  showLineCounts: boolean = true,
  aiInstructions?: string,
  scanner: ScannerOptions = {},
  onProgress?: (text: string) => void,
  includePromptSection: boolean = true,
  includeProjectInstructions: boolean = true,
  additionalAiInstructions: string = "",
  includeSkills: boolean = true,
  fileListTokenLimit: number = 1000,
  runMode: RunMode = DEFAULT_RUN_MODE,
): Promise<GenerateResult> {
  onProgress?.("Scanning project files…");
  const allFiles = await collectNonIgnoredFiles(rootDir, scanner);

  const attachPatterns = tokenize(state.attach);
  const excludePatterns = tokenize(state.exclude);
  const attachedFiles = state.files
    ? selectFiles(allFiles, attachPatterns, excludePatterns)
    : [];

  const computeLineCounts = state.projectStructure && showLineCounts;
  // Attached files get their line count derived from the same read used to
  // embed them (in `buildContext`), so only the files that are NOT attached
  // need a separate dedicated read here.
  const attachedSet = new Set(attachedFiles);
  const toCount = allFiles.filter((f) => !attachedSet.has(f));
  const lineCounts = computeLineCounts
    ? await collectLineCounts(
        rootDir,
        toCount,
        onProgress &&
          throttledPercent(toCount.length, (percent) =>
            onProgress(`Counting lines… ${percent}%`),
          ),
      )
    : undefined;

  onProgress?.(
    attachedFiles.length > 0
      ? `Reading ${attachedFiles.length} file(s)…`
      : "Building output…",
  );

  return buildContext(
    rootDir,
    {
      includeStructure: state.projectStructure,
      includeDiffFormat: state.diffFormat,
      includeFiles: state.files,
      includePromptTail: includePromptSection,
      aiInstructions,
      additionalAiInstructions,
      projectInstructions:
        state.diffFormat && includeProjectInstructions
          ? await loadProjectInstructions(
              rootDir,
              createEmbeddingGuard(rootDir, scanner),
            )
          : undefined,
      skills:
        state.diffFormat && includeSkills
          ? await loadSkills(
              rootDir,
              allFiles,
              createEmbeddingGuard(rootDir, scanner),
            )
          : undefined,
      lineCounts,
      computeLineCounts,
      fileListTokenLimit,
      runMode,
    },
    attachedFiles,
    allFiles,
    scanner,
    onProgress &&
      throttledPercent(attachedFiles.length, (percent) =>
        onProgress(`Reading files… ${percent}%`),
      ),
  );
}

/**
 * Files-only variant of `generateContext`: selects files with the attach and
 * exclude patterns and embeds just their contents. No AI instructions, project
 * structure or project instructions. The trailing `# Prompt` section is kept
 * unless `includePromptSection` is false. Throws when nothing matches, so the
 * caller never replaces the clipboard with an empty result.
 */
export async function generateFilesContext(
  rootDir: string,
  state: UiState,
  scanner: ScannerOptions = {},
  onProgress?: (text: string) => void,
  includePromptSection: boolean = true,
): Promise<GenerateResult> {
  onProgress?.("Scanning project files…");
  const allFiles = await collectNonIgnoredFiles(rootDir, scanner);
  const attachedFiles = selectFiles(
    allFiles,
    tokenize(state.attach),
    tokenize(state.exclude),
  );
  if (attachedFiles.length === 0) {
    throw new Error(
      "No files match the patterns in Files to include. Nothing was copied.",
    );
  }

  onProgress?.(`Reading ${attachedFiles.length} file(s)…`);
  return buildContext(
    rootDir,
    {
      includeStructure: false,
      includeDiffFormat: false,
      includeFiles: true,
      includePromptTail: includePromptSection,
    },
    attachedFiles,
    allFiles,
    scanner,
    onProgress &&
      throttledPercent(attachedFiles.length, (percent) =>
        onProgress(`Reading files… ${percent}%`),
      ),
  );
}

/**
 * Counts raw lines per file for the "Project struct" listing. A file that
 * `countFileLines` can't count (oversized or binary) is left out of the map
 * entirely, so it renders in the listing with no count rather than a 0.
 */
async function collectLineCounts(
  rootDir: string,
  files: string[],
  onProgress?: (done: number) => void,
): Promise<Record<string, number | undefined>> {
  let done = 0;
  const counted = await mapLimit(files, READ_CONCURRENCY, async (relPath) => {
    try {
      return await countFileLines(path.join(rootDir, relPath));
    } catch {
      return undefined;
    } finally {
      done += 1;
      onProgress?.(done);
    }
  });
  const counts: Record<string, number | undefined> = {};
  files.forEach((relPath, index) => {
    counts[relPath] = counted[index];
  });
  return counts;
}

/**
 * Only the listed files are embedded: the project info, "AI instructions",
 * and "Prompt" sections are never added, so a mid-conversation supplement
 * pastes cleanly on top of the context already in the chat instead of
 * repeating scaffolding the chatbot has already seen. The file reads still go
 * through the exact same `buildContext` pipeline as "Context".
 *
 * Naming a file here grants no access: the same `.gitignore` rules that shape
 * "Context"'s candidate pool apply, and the whole list is validated up front so
 * a single unacceptable path aborts the run instead of producing partial
 * context.
 */
/** @deprecated Superseded by `moreContext` (cat/grep command lists); kept until the docs/tests cleanup pass. */
export async function moreFiles(
  rootDir: string,
  pathList: string,
  includeFiles: boolean = true,
): Promise<GenerateResult> {
  if (!includeFiles) {
    return buildContext(
      rootDir,
      {
        includeStructure: false,
        includeDiffFormat: false,
        includeFiles: false,
        includePromptTail: false,
      },
      [],
      [],
    );
  }

  const attachedFiles = parsePathList(pathList);

  // Validate before touching the clipboard/output: if any listed path can't be
  // embedded (missing, a directory, ignored by `.gitignore`, outside the root),
  // abort and report each one with its reason.
  const rejected = await findRejectedPaths(rootDir, attachedFiles);
  if (rejected.length > 0) {
    const detail = rejected.map((r) => `${r.path} (${r.reason})`).join(", ");
    throw new Error(`Cannot embed: ${detail}`);
  }

  return buildContext(
    rootDir,
    {
      includeStructure: false,
      includeDiffFormat: false,
      includeFiles: true,
      includePromptTail: false,
    },
    attachedFiles,
    [],
  );
}

// Splits clipboard text into relative paths, one per line, the way Python's
// str.split() drops empty pieces: surrounding whitespace trimmed, blank lines
// (including runs of consecutive newlines) skipped, duplicates removed while
// preserving order.
function parsePathList(pathList: string): string[] {
  const seen = new Set<string>();
  const files: string[] = [];
  for (const line of pathList.split(/\r?\n/)) {
    const rel = line.trim();
    if (!rel || seen.has(rel)) {
      continue;
    }
    seen.add(rel);
    files.push(rel);
  }
  return files;
}

// Checks each path against the embedding guard and the filesystem, returning
// the ones that must not be embedded along with why. Directories are rejected
// as clearly as missing files, since only file contents can be embedded.
async function findRejectedPaths(
  rootDir: string,
  relPaths: string[],
  scanner: ScannerOptions = {},
): Promise<{ path: string; reason: string }[]> {
  const guard = createEmbeddingGuard(rootDir, scanner);
  const rejected: { path: string; reason: string }[] = [];

  for (const rel of relPaths) {
    const verdict = await guard(rel);
    if (!verdict.ok) {
      rejected.push({
        path: rel,
        reason: verdict.reason ?? "cannot be embedded",
      });
      continue;
    }
    try {
      const stat = await fs.stat(verdict.absPath ?? path.join(rootDir, rel));
      if (!stat.isFile()) {
        rejected.push({ path: rel, reason: "not a file" });
      }
    } catch {
      rejected.push({ path: rel, reason: "not found" });
    }
  }

  return rejected;
}

// Which optional sections to wrap around the embedded files. Kept separate
// from `UiState` so callers ("Context" vs. "More Context") can opt in explicitly.
interface SectionOptions {
  includeStructure: boolean;
  includeDiffFormat: boolean;
  includeFiles: boolean;
  includePromptTail: boolean;
  aiInstructions?: string;
  additionalAiInstructions?: string;
  projectInstructions?: string;
  /** Skills found under `.agent/skills`, listed in AI instructions. */
  skills?: SkillInfo[];
  /** Per-file raw line counts for the Project struct listing. */
  lineCounts?: Record<string, number | undefined>;
  /**
   * When true, the attached-file read pass below also derives each attached
   * file's line count from the content it just read, merging it into
   * `lineCounts` instead of leaving that file to `collectLineCounts`.
   */
  computeLineCounts?: boolean;
  /** Token limit at which the file listing collapses to root-level entries. */
  fileListTokenLimit?: number;
  /** Selects the Workflow steps in the built-in AI instructions. */
  runMode?: RunMode;
}

// Reads every selected file and assembles the final Markdown. Shared by
// `generateContext` and `moreFiles`, and the only place that reads files for
// embedding — each path clears the embedding guard first, so anything
// `.gitignore` hides can never be embedded regardless of which feature listed
// it. A path that can't be read (e.g. deleted between validation and reading)
// degrades to a placeholder instead of failing the whole run.
async function buildContext(
  rootDir: string,
  options: SectionOptions,
  attachedFiles: string[],
  allFiles: string[],
  scanner: ScannerOptions = {},
  onProgress?: (done: number) => void,
): Promise<GenerateResult> {
  const guard = createEmbeddingGuard(rootDir, scanner);
  const lineCounts: Record<string, number | undefined> = {
    ...options.lineCounts,
  };
  let done = 0;
  const contents = await mapLimit(
    attachedFiles,
    READ_CONCURRENCY,
    async (relPath) => {
      try {
        const verdict = await guard(relPath);
        if (!verdict.ok) {
          if (verdict.reason === "ignored by .gitignore") {
            return `<!-- Ignored by .gitignore: ${relPath} -->`;
          }
          return `<!-- ${verdict.reason ?? "Cannot embed"}: ${relPath} -->`;
        }

        const absPath = verdict.absPath ?? path.join(rootDir, relPath);
        const result = await readFileSafe(absPath);
        if (options.computeLineCounts) {
          lineCounts[relPath] = result.skipped
            ? undefined
            : countLines(result.content ?? "");
        }
        return result.skipped ? `[${result.reason}]` : (result.content ?? "");
      } catch (e) {
        return `<!-- Error reading file: ${relPath} (${String(e)}) -->`;
      } finally {
        done += 1;
        onProgress?.(done);
      }
    },
  );

  const fileContents: Record<string, string> = {};
  attachedFiles.forEach((relPath, index) => {
    fileContents[relPath] = contents[index];
  });

  const markdown = buildMarkdown({
    allFiles,
    attachedFiles,
    fileContents,
    includeStructure: options.includeStructure,
    includeDiffFormat: options.includeDiffFormat,
    includeFiles: options.includeFiles,
    includePromptTail: options.includePromptTail,
    lineCounts: options.computeLineCounts ? lineCounts : options.lineCounts,
    aiInstructions: options.aiInstructions,
    additionalAiInstructions: options.additionalAiInstructions,
    projectInstructions: options.projectInstructions,
    skills: options.skills,
    rootDirName: path.basename(rootDir),
    fileListTokenLimit: options.fileListTokenLimit,
    runMode: options.runMode,
  });

  return {
    markdown,
    allFiles,
    attachedFiles,
    tokenCount: estimateTokens(markdown),
  };
}
