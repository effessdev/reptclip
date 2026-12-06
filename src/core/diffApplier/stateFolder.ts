// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import ignore from "ignore";
import { STATE_DIR_NAME } from "../gitignoreScanner/types";
import { assertWritableTarget, readCurrentContent } from "./files";
import { resolveFile } from "./paths";
import type { FilePlan } from "./types";

const ENTRY_COMMENT = [
  "# ReptClip (VS Code extension) saves per-project data in this folder: the",
  "# panel's checkboxes and file patterns, and the hash of the last applied diff.",
  "# It is specific to your machine, so git should not track it.",
  "# ReptClip added this entry automatically. Remove it to track the folder, or",
  "# turn off the reptclip.storeProjectState setting to stop using the folder.",
];

function withStateEntry(text: string): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  let base = text;
  if (base !== "") {
    if (!base.endsWith("\n")) {
      base += eol;
    }
    base += eol;
  }
  return base + [...ENTRY_COMMENT, `${STATE_DIR_NAME}/`].join(eol) + eol;
}

/**
 * Adds the `.reptclip/` entry to the project's root `.gitignore` as one more
 * planned change, so it is previewed and written together with the block.
 *
 * `ready` says whether the state folder may be created afterwards: it is not
 * when the same block deletes the `.gitignore`. `added` is set only when this
 * created a plan of its own; an entry merged into a plan the block already had
 * stays part of that plan.
 */
export async function planStateIgnore(
  rootDir: string,
  plans: Map<string, FilePlan>,
  overrides: Map<string, string> | undefined,
): Promise<{ ready: boolean; added?: FilePlan }> {
  const target = await resolveFile(rootDir, ".gitignore");
  await assertWritableTarget(target.absPath, ".gitignore");

  const existing = plans.get(target.absPath);
  if (existing?.deleted) {
    return { ready: false };
  }
  const current = existing
    ? existing.content
    : await readCurrentContent(target.absPath, overrides);
  const text = current ?? "";

  if (ignore().add(text).ignores(`${STATE_DIR_NAME}/`)) {
    return { ready: true };
  }

  const updated = withStateEntry(text);
  if (existing) {
    existing.content = updated;
    return { ready: true };
  }
  const plan: FilePlan = {
    absPath: target.absPath,
    relPath: ".gitignore",
    existed: current !== undefined,
    original: current,
    content: updated,
    deleted: false,
  };
  plans.set(target.absPath, plan);
  return { ready: true, added: plan };
}
