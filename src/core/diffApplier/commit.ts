// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import * as fs from "fs/promises";
import { createEmbeddingGuard } from "../gitignoreScanner";
import { assertWritableTarget, readCurrentContent } from "./files";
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
  assertBuffersCurrent?: (paths: readonly string[]) => void | Promise<void>,
  bufferOverrides?: Map<string, string>,
  enforceEditLimit: boolean = true,
): Promise<{ modified: number; created: number; deleted: number }> {
  const items = Array.from(plans);
  const edit = new vscode.WorkspaceEdit();

  let modified = 0;
  let created = 0;
  let deleted = 0;

  // Files whose edits land in an in-memory document buffer.
  const touched: vscode.Uri[] = [];

  // Version of every target when it was opened for the edit. `openTextDocument`
  // returns the live document, so this also covers a target the user already
  // had open. The dirty-buffer check below cannot see an edit that lands after
  // it, because the buffer was clean when it ran, and the full-range replace is
  // positional: a keystroke in that window would be typed over.
  const openedVersions = new Map<vscode.TextDocument, { version: number; relPath: string }>();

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
    openedVersions.set(doc, { version: doc.version, relPath: plan.relPath });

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

  // The plans were built before every confirmation dialog. Re-check the paths
  // themselves last: a file that appeared where a create is about to write, or
  // changed after a plan captured its content, must fail the whole apply
  // instead of overwriting the newer data.
  const changed: string[] = [];
  for (const plan of items) {
    const current = await readCurrentContent(
      plan.absPath,
      bufferOverrides,
      enforceEditLimit,
    );
    const unchanged = plan.existed
      ? current === plan.original
      : current === undefined;
    if (!unchanged) {
      changed.push(plan.relPath);
    }
  }
  if (changed.length > 0) {
    throw new Error(
      `Files changed while the diff was being prepared: ${changed.join(", ")}. Nothing was applied.`,
    );
  }

  // A document opened after the buffer snapshot is not in its version map, so
  // `assertBuffersCurrent` cannot see it. If it is dirty, the full-range
  // replace below would overwrite unsaved text; refuse unless its text is
  // exactly what the plan was built from.
  //
  // Match by file identity, not by spelling: a document may be open through a
  // junction/symlink or with different casing, and the diff path is written
  // as-is. Every document that resolves to the planned file is checked, not
  // just the first one.
  const openDocuments = (vscode.workspace.textDocuments ?? []).filter(
    (candidate) => candidate.uri.scheme === "file" && candidate.isDirty,
  );
  const identityOf = async (absPath: string): Promise<string | undefined> => {
    try {
      const stat = await fs.stat(absPath, { bigint: true });
      return stat.ino !== 0n ? `${stat.dev}:${stat.ino}` : undefined;
    } catch {
      return undefined;
    }
  };
  const byPath = new Map<string, typeof openDocuments>();
  const byIdentity = new Map<string, typeof openDocuments>();
  for (const document of openDocuments) {
    const samePath = byPath.get(document.uri.fsPath);
    if (samePath === undefined) {
      byPath.set(document.uri.fsPath, [document]);
    } else {
      samePath.push(document);
    }
    const identity = await identityOf(document.uri.fsPath);
    if (identity !== undefined) {
      const sameIdentity = byIdentity.get(identity);
      if (sameIdentity === undefined) {
        byIdentity.set(identity, [document]);
      } else {
        sameIdentity.push(document);
      }
    }
  }

  const unsaved: string[] = [];
  for (const plan of items) {
    const documents = new Set(byPath.get(plan.absPath) ?? []);
    const identity = await identityOf(plan.absPath);
    if (identity !== undefined) {
      for (const document of byIdentity.get(identity) ?? []) {
        documents.add(document);
      }
    }
    if (documents.size === 0) {
      continue;
    }
    const expected = plan.existed ? plan.original : undefined;
    if ([...documents].some((document) => document.getText() !== expected)) {
      unsaved.push(plan.relPath);
    }
  }
  if (unsaved.length > 0) {
    throw new Error(
      `Documents have unsaved changes that are not part of this operation: ${unsaved.join(", ")}. Nothing was applied.`,
    );
  }

  // Buffers last: the reread above is another await, and a clean document that
  // was edited meanwhile has no override to compare against. VS Code captures
  // document versions when the edit is applied, and the hook's version scan is
  // its last step, so nothing that can change a version happens between it and
  // `applyEdit`.
  await assertBuffersCurrent?.(items.map((plan) => plan.absPath));

  // Synchronous and last: nothing awaits between this loop and `applyEdit`, so
  // a version read here is the state the edit is applied to.
  const movedInEditor: string[] = [];
  for (const [document, opened] of openedVersions) {
    if (document.version !== opened.version) {
      movedInEditor.push(opened.relPath);
    }
  }
  if (movedInEditor.length > 0) {
    throw new Error(
      `Files changed while the diff was being prepared: ${movedInEditor.join(", ")}. Nothing was applied.`,
    );
  }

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
