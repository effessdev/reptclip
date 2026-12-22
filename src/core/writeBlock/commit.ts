// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import * as fs from "fs/promises";
import { existsSync, readFileSync } from "fs";
import { createEmbeddingGuard } from "../gitignoreScanner";
import {
  assertWritableTarget,
  findBufferOverride,
  isFileDocument,
  readCurrentContent,
} from "./files";
import { ApplyFailure } from "./errors";
import { resolveFile } from "./paths";
import type { FilePlan } from "./types";

/**
 * Turns file plans into disk changes through a single workspace edit.
 *
 * Creates, modifies, or deletes each file and saves dirty buffers. The preview
 * shows the result, so nothing is opened or revealed here; undo/redo share this
 * path and therefore do not steal focus either. Shared by applyDiffs and
 * applySnapshot.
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
  /** Whether the workspace edit has any operation at all. */
  let operations = 0;

  // Files whose edits land in an in-memory document buffer.
  const touched: Array<{ uri: vscode.Uri; relPath: string }> = [];

  // Version of every target when it was opened for the edit. `openTextDocument`
  // returns the live document, so this also covers a target the user already
  // had open. The dirty-buffer check below cannot see an edit that lands after
  // it, because the buffer was clean when it ran, and the full-range replace is
  // positional: a keystroke in that window would be typed over.
  const openedVersions = new Map<
    vscode.TextDocument,
    { version: number; relPath: string }
  >();

  for (const plan of items) {
    const uri = vscode.Uri.file(plan.absPath);

    // An existing file whose planned content equals its original is not a
    // change. Editing and saving it would persist a dirty buffer that the
    // preview never showed.
    if (plan.existed && !plan.deleted && plan.content === plan.original) {
      continue;
    }

    if (plan.deleted) {
      edit.deleteFile(uri, { ignoreIfNotExists: true });
      deleted++;
      operations += 1;
      continue;
    }

    if (!plan.existed) {
      // No overwrite: a file that appeared between the disk check and this
      // edit must make the whole apply fail, not be replaced. The checkpoint
      // recorded "did not exist", so it could not restore displaced content.
      edit.createFile(uri, { overwrite: false, ignoreIfExists: false });
      edit.insert(uri, new vscode.Position(0, 0), plan.content);
      created++;
      operations += 1;
      touched.push({ uri, relPath: plan.relPath });
      continue;
    }

    const doc = await vscode.workspace.openTextDocument(uri);
    const fullRange = new vscode.Range(0, 0, doc.lineCount, 0);
    openedVersions.set(doc, { version: doc.version, relPath: plan.relPath });

    edit.replace(doc.uri, fullRange, plan.content);
    modified++;
    operations += 1;
    touched.push({ uri, relPath: plan.relPath });
  }

  // A set made only of no-ops has nothing to edit or save.
  if (operations === 0) {
    return { modified, created, deleted };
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
  // The disk content each plan replaces, read before the edit. A failed save
  // leaves it there; Undo needs it as the baseline because `plan.original` is
  // the buffer text when the editor had unsaved changes.
  const diskBefore = new Map<string, string | undefined>();
  for (const plan of items) {
    const override = await findBufferOverride(bufferOverrides, plan.absPath);
    // One disk read serves both the check and the baseline when no buffer
    // overrides the file; with an override the check is the buffer text and
    // the baseline still needs the disk. A second read would let another
    // process change the file between the check and the recorded baseline.
    const disk = await readCurrentContent(
      plan.absPath,
      undefined,
      override === undefined ? enforceEditLimit : false,
    );
    const current = override ?? disk;
    diskBefore.set(plan.relPath, disk);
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
    (candidate) => isFileDocument(candidate.uri) && candidate.isDirty,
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

  // Creates are checked synchronously here too: with `overwrite: false` VS Code
  // refuses a file that appeared, but a mixed edit may already have applied its
  // other operations by then (no rollback is promised), so the check must fail
  // before anything runs. The checks from the version scan to the delete
  // re-read below are synchronous, so no await lets the disk change under them.
  const appeared = items
    .filter((plan) => !plan.existed && existsSync(plan.absPath))
    .map((plan) => plan.relPath);
  if (appeared.length > 0) {
    throw new Error(
      `Files changed while the diff was being prepared: ${appeared.join(", ")}. Nothing was applied.`,
    );
  }

  // A deletion removes whatever is on the disk now. The content check ran
  // before every await above; re-read the disk synchronously, so a write that
  // landed in between cannot be deleted without the warning. Undo/redo carry
  // the baseline the user accepted; a diff apply uses the commit-time read.
  const movedOnDisk = items
    .filter((plan) => plan.deleted)
    .filter((plan) => {
      const expected =
        plan.checkDisk === true
          ? plan.diskOriginal
          : diskBefore.get(plan.relPath);
      const actual = existsSync(plan.absPath)
        ? readFileSync(plan.absPath, "utf8")
        : undefined;
      return actual !== expected;
    })
    .map((plan) => plan.relPath);
  if (movedOnDisk.length > 0) {
    throw new Error(
      `Files changed while the diff was being prepared: ${movedOnDisk.join(", ")}. Nothing was applied.`,
    );
  }

  const applied = await vscode.workspace.applyEdit(edit);

  if (!applied) {
    // The last-moment checks above narrow this to a race between them and
    // `applyEdit`; VS Code does not promise rollback for a refused bulk edit,
    // so the message must not claim the tree is untouched. Nothing can be
    // attributed to this operation, so no recovery entry is recorded.
    throw new ApplyFailure(
      "after-edit",
      "VS Code refused to apply the workspace edit. Some files may have changed; check them before retrying.",
      { attributable: false },
    );
  }

  // Persist changes while preserving the editor undo stack. `save()` reports a
  // refusal with `false`, not an exception: treating it as success would tell
  // the agent "Applied" while the disk still holds the old text.
  const failedSaves: Array<{ relPath: string; disk: string | undefined }> = [];
  const plansByRel = new Map(items.map((plan) => [plan.relPath, plan]));
  for (const { uri, relPath } of touched) {
    const failed = () => {
      // A creation's "disk" is the empty file the host made; anything else is
      // the content the plan replaced, captured before the edit.
      const plan = plansByRel.get(relPath);
      failedSaves.push({
        relPath,
        disk: plan?.existed === false ? "" : diskBefore.get(relPath),
      });
    };
    try {
      const doc = await vscode.workspace.openTextDocument(uri);
      // `save()` reports a refusal with `false`; a host that returns nothing is
      // treated as saved, which matches the documented `Promise<boolean>`.
      if ((await doc.save()) === false) {
        failed();
      }
    } catch {
      failed();
    }
  }
  if (failedSaves.length > 0) {
    const names = failedSaves.map((file) => file.relPath).join(", ");
    throw new ApplyFailure(
      "after-edit",
      `VS Code applied the edit but could not save: ${names}. Some files may have changed; check them before retrying.`,
      { unsaved: failedSaves },
    );
  }

  return { modified, created, deleted };
}
