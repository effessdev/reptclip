// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import { createEmbeddingGuard } from "../gitignoreScanner";
import { assertWritableTarget } from "./files";
import { resolveFile } from "./paths";
import type { FilePlan } from "./types";

/**
 * Turns file plans into disk changes through a single workspace edit.
 *
 * Creates, modifies, or deletes each file, saves dirty buffers, and reveals
 * affected files in the editor. Shared by applyDiffs and applySnapshot.
 */
export async function commitPlans(
  rootDir: string,
  plans: Iterable<FilePlan>,
  assertBuffersCurrent?: () => void,
): Promise<{ modified: number; created: number; deleted: number }> {
  const items = Array.from(plans);
  const edit = new vscode.WorkspaceEdit();

  let modified = 0;
  let created = 0;
  let deleted = 0;

  // Files whose edits land in an in-memory document buffer.
  const touched: vscode.Uri[] = [];

  for (const plan of items) {
    const uri = vscode.Uri.file(plan.absPath);

    if (plan.deleted) {
      edit.deleteFile(uri, { ignoreIfNotExists: true });
      deleted++;
      continue;
    }

    if (!plan.existed) {
      edit.createFile(uri, { overwrite: true });
      edit.insert(uri, new vscode.Position(0, 0), plan.content);
      created++;
      touched.push(uri);
      continue;
    }

    const doc = await vscode.workspace.openTextDocument(uri);
    const fullRange = new vscode.Range(0, 0, doc.lineCount, 0);

    edit.replace(doc.uri, fullRange, plan.content);
    modified++;
    touched.push(uri);
  }

  // Last line of defence, after every await and dialog. Every target — a
  // deletion included, because VS Code deletes by path and a parent swapped for
  // a junction would carry that deletion outside — must still resolve inside
  // the workspace, outside `.git`, and inside the ignore rules. The embedding
  // verdict from planning describes the path as it was then: a file swapped for
  // a link to an ignored one during the dialog would otherwise be written.
  const isEmbeddable = createEmbeddingGuard(rootDir);
  for (const plan of items) {
    const resolved = await resolveFile(rootDir, plan.relPath);
    if (resolved.realRelPath.split("/").includes(".git")) {
      throw new Error(
        `Cannot edit ${plan.relPath}: it now resolves inside .git. Nothing was applied.`,
      );
    }
    const verdict = await isEmbeddable(resolved.realRelPath);
    if (!verdict.ok) {
      throw new Error(
        `Cannot edit ${plan.relPath}: ${verdict.reason ?? "it is ignored"}. Nothing was applied.`,
      );
    }
    // Deleting or moving one name of a hard link leaves the other names intact,
    // so only a content write needs the writable-target check.
    if (!plan.deleted) {
      await assertWritableTarget(plan.absPath, plan.relPath);
    }
  }

  // Buffers last: every await above can let an editor change under us, and
  // VS Code captures document versions when the edit is applied, so a check
  // made before the loop would not see that change.
  assertBuffersCurrent?.();

  const applied = await vscode.workspace.applyEdit(edit);

  if (!applied) {
    throw new Error("VS Code refused to apply the workspace edit.");
  }

  // Persist changes while preserving the editor undo stack.
  for (const uri of touched) {
    const doc = await vscode.workspace.openTextDocument(uri);
    await doc.save();
  }

  // Open affected files as pinned tabs without repeatedly stealing focus.
  for (const uri of touched) {
    await vscode.window.showTextDocument(uri, {
      preview: false,
      preserveFocus: true,
    });
  }

  // Reveal the first affected file so focus lands somewhere predictable.
  if (touched.length > 0) {
    await vscode.window.showTextDocument(touched[0], { preview: false });
  }

  return { modified, created, deleted };
}
