// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import { DEFAULT_RUN_MODE, type RunMode } from "./runMode";

import * as path from "path";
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
import { buildMarkdown } from "./markdownBuilder";
import { estimateTokens } from "../tokens/tokenEstimator";
import { GenerateResult, UiState } from "../types";

/** How many files the "Context" click may have open at once. */
const READ_CONCURRENCY = 32;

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
      // The `# Prompt` tail is added by `clipboard.ts` when the markdown is
      // copied, so the generated body never includes one. Callers that write
      // the markdown to a file or ship it over MCP get the same body.
      includePromptTail: false,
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
 * structure or project instructions. Throws when nothing matches, so the
 * caller never replaces the clipboard with an empty result.
 */
export async function generateFilesContext(
  rootDir: string,
  state: UiState,
  scanner: ScannerOptions = {},
  onProgress?: (text: string) => void,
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
      // See `generateContext`: the `# Prompt` tail is added by clipboard.ts.
      includePromptTail: false,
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

// Which optional sections to wrap around the embedded files. Kept separate
// from `UiState` so callers ("Context" vs. "files only") can opt in explicitly.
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
// `generateContext` and `generateFilesContext`, and the only place that reads files for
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
