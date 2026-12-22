// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import { TIP } from "../clipboard";
import { projectKey } from "../projectKey";

/**
 * What the last Execute click actually ran, and the exact text that click put
 * on the clipboard. The panel copies its own status and error text there, so a
 * second click used to parse that text as a block and fail with "must start
 * with block-type"; with this record the click is a retry instead.
 *
 * Kept in memory on purpose: a block can be a large diff, and a copy of the
 * user's code in `globalState` would outlive the session that produced it. The
 * map is keyed by the project so a retry in one folder never runs another
 * folder's block, and it lives for the extension host, not for one panel view.
 *
 * The match is by text, so two different diffs whose summaries are identical
 * (`Applied: 1 modified, …`) look the same. The worst case is a re-run that the
 * "same diff" guard asks about first, never a silent second apply.
 */
export interface LastExecution {
  /** The clipboard text that was executed (the block, header included). */
  block: string;
  /** The text this click copied, if it copied anything. */
  output: string;
}

const lastByProject = new Map<string, LastExecution>();

/** The record as it stands now, before this click changes anything. */
export function peekExecution(rootDir: string): LastExecution | undefined {
  return lastByProject.get(projectKey(rootDir));
}

/**
 * Windows puts text on the clipboard with CRLF line endings, so what is read
 * back is not byte-identical to what was written even when the text is the
 * same. Read output is multi-line, which makes this the normal case there.
 *
 * The remembered `output` is the raw text handed to `copyToClipboard`, before
 * it normalizes trailing newlines onto the clipboard; what is actually read
 * back from the clipboard carries that normalization. Trailing newlines are
 * stripped here too so that difference never breaks the retry match.
 */
function normalizeClipboardText(text: string): string {
  const normalized = text.replace(/\r\n/g, "\n");
  const withoutTip = normalized.startsWith(TIP)
    ? normalized.slice(TIP.length)
    : normalized;
  return withoutTip
    .replace(/^# (?:Block output|Initial context)\n\n/, "")
    .replace(/\n*# Prompt\n*$/, "")
    .replace(/\n+$/, "");
}

/** Remembers the block and the output of the click that just finished. */
export function rememberExecution(
  rootDir: string,
  block: string,
  output: string,
): void {
  lastByProject.set(projectKey(rootDir), { block, output });
}

/**
 * The block to run for this click: the remembered one when the clipboard still
 * holds what the click saw at its start, otherwise the clipboard itself.
 *
 * The record is passed in rather than looked up here: a concurrent click may
 * have written a newer one while this click was waiting on project state, and
 * this click never saw it. Using the live map would let it run a block that
 * belongs to another click.
 */
export function resolveExecution(
  clipboardText: string,
  seenAtClick: LastExecution | undefined,
): string {
  if (
    seenAtClick &&
    normalizeClipboardText(clipboardText) ===
      normalizeClipboardText(seenAtClick.output)
  ) {
    return seenAtClick.block;
  }
  return clipboardText;
}

/**
 * Forgets a record, but only the one this click saw when it started.
 *
 * A click reads the clipboard, awaits project state, and only then parses; a
 * concurrent click can write a newer record in that window. Deleting whatever
 * is current would throw that newer retry away, so identity decides: if the
 * entry is still `expected`, it was this click's to clear.
 */
export function clearExecution(
  rootDir: string,
  expected: LastExecution | undefined,
): void {
  const key = projectKey(rootDir);
  if (lastByProject.get(key) === expected) {
    lastByProject.delete(key);
  }
}
