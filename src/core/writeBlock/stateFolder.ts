// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import ignore from "ignore";
import * as fs from "fs/promises";
import { STATE_DIR_NAME } from "../gitignoreScanner/types";
import { assertWritableTarget, readCurrentContent } from "./files";
import { resolveFile } from "./paths";

const ENTRY_COMMENT = [
  "# ReptClip (VS Code extension) saves per-project data in this folder: the",
  "# panel's checkboxes and file patterns, and the hash of the last applied write block.",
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
 * Adds a `.reptclip/` entry to the project's root `.gitignore`, unless one is
 * already in effect. Used only by the "Initialize ReptClip" command: creating
 * the state folder is no longer something a write block does on the side, so
 * there is no plan/preview integration here, just a direct, explicit write.
 *
 * Returns whether an entry was added.
 */
export async function addStateIgnoreEntry(rootDir: string): Promise<boolean> {
  const target = await resolveFile(rootDir, ".gitignore");
  await assertWritableTarget(target.absPath, ".gitignore");
  const current = await readCurrentContent(target.absPath, undefined);
  const text = current ?? "";

  if (ignore().add(text).ignores(`${STATE_DIR_NAME}/`)) {
    return false;
  }

  await fs.writeFile(target.absPath, withStateEntry(text), "utf8");
  return true;
}
