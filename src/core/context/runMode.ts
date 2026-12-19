// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import type { RunMode } from "../types";

export type { RunMode };

export const DEFAULT_RUN_MODE: RunMode = "normal";

const RUN_MODES: readonly RunMode[] = ["strict", "normal", "lazy"];

/**
 * Narrows an untrusted value (it comes from the webview) to a `RunMode`,
 * falling back to the default for anything unrecognised.
 */
export function parseRunMode(value: unknown): RunMode {
  return RUN_MODES.find((mode) => mode === value) ?? DEFAULT_RUN_MODE;
}

/**
 * Values filled into the placeholders of the "Workflow" steps in
 * `ai-instructions.md`. The steps are the same in every mode; only these
 * numbers and phrases differ.
 */
export const WORKFLOW_VALUES: Record<RunMode, Record<string, string>> = {
  strict: {
    SPLIT_LINES: "200",
    CAT_LINES: "50",
    READ_STYLE: 'Read only those, and never read a file "just in case".',
    MISSING_COUNT: "long",
  },
  normal: {
    SPLIT_LINES: "500",
    CAT_LINES: "250",
    READ_STYLE: "Read only those.",
    MISSING_COUNT: "long",
  },
  lazy: {
    SPLIT_LINES: "1000",
    CAT_LINES: "1000",
    READ_STYLE:
      "If you are unsure whether a file is related, read it anyway: it saves a round.",
    MISSING_COUNT: "short",
  },
};

/** Lazy mode uses its own, larger limit for the file listing. */
export function pickFileListTokenLimit(
  mode: RunMode,
  normalLimit: number,
  lazyLimit: number,
): number {
  return mode === "lazy" ? lazyLimit : normalLimit;
}
