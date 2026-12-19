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

/** Lazy mode uses its own, larger limit for the file listing. */
export function pickFileListTokenLimit(
  mode: RunMode,
  normalLimit: number,
  lazyLimit: number,
): number {
  return mode === "lazy" ? lazyLimit : normalLimit;
}
