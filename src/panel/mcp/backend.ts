// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * The editor side of the MCP tools. It adds no file access of its own: reads go
 * through the same pipeline as a Read Block and writes through the same one as
 * a Write Block, so ignore rules, path checks, preview and Undo all apply.
 *
 * The difference from the panel is that nobody clicked anything, so every
 * dialog has a time limit and counts silence as "no".
 */

import * as vscode from "vscode";
import * as path from "path";
import { generateContext } from "../../core/context/generateContext";
import { isAutoRunPath } from "../../core/mcp/sensitivePaths";
import type { ToolBackend } from "../../core/mcp/tools";
import {
  MISSING_HEADER_MESSAGE,
  parseExecuteBlock,
} from "../../core/executeParser";
import { parseDiffBlocks } from "../../core/diffApplier";
import { resolveFile } from "../../core/diffApplier/paths";
import { runReadCommands } from "../../core/moreContext";
import { rememberOutlineHash } from "../../core/moreContext/outlineHashes";
import type { MoreContextCommand } from "../../core/moreContext/types";
import { formatSecretWarning, scanSections } from "../../core/secrets/scan";
import { defaultUiState } from "../../core/types";
import {
  commitWriteBlock,
  createWritePrompts,
  type WritePrompts,
} from "../ReptClipViewProvider/apply";
import type { CheckpointHistory } from "../ReptClipViewProvider/history";
import { createOutlineProvider } from "../ReptClipViewProvider/outline";
import {
  approvePendingPreview,
  cancelPendingPreview,
  hasPendingPreview,
  onPendingPreviewChange,
  pendingPreviewSession,
} from "../ReptClipViewProvider/preview";
import { warnsOnSecrets } from "../ReptClipViewProvider/secrets";

/** How long a dialog raised by an MCP request waits for an answer. */
export const DIALOG_TIMEOUT_MS = 2 * 60 * 1000;

/** The parts of the panel an MCP write has to keep informed. */
export interface PanelLink {
  history: CheckpointHistory;
  /** Marks a write as running so the panel's Undo/Redo waits for it. */
  writeStarted(): void;
  writeFinished(rootDir: string): void;
}

const config = (rootDir: string) =>
  vscode.workspace.getConfiguration("reptclip", vscode.Uri.file(rootDir));

/**
 * A modal yes/no question that answers "no" when the client gives up or the
 * user does not respond in time.
 */
async function ask(
  message: string,
  button: string,
  signal: AbortSignal,
): Promise<boolean> {
  if (signal.aborted) {
    return false;
  }
  let timer: NodeJS.Timeout | undefined;
  let onAbort: (() => void) | undefined;
  const givenUp = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), DIALOG_TIMEOUT_MS);
    onAbort = () => resolve(undefined);
    signal.addEventListener("abort", onAbort);
  });
  try {
    const choice = await Promise.race([
      vscode.window.showWarningMessage(message, { modal: true }, button),
      givenUp,
    ]);
    // A click that arrives after the client left must not count.
    return choice === button && !signal.aborted;
  } finally {
    clearTimeout(timer);
    if (onAbort) {
      signal.removeEventListener("abort", onAbort);
    }
  }
}

/** Refuses text that looks like it holds a credential unless the user allows it. */
async function guardSecrets(
  rootDir: string,
  markdown: string,
  signal: AbortSignal,
): Promise<string> {
  if (
    warnsOnSecrets(config(rootDir).inspect<boolean>("warnOnSecrets")) &&
    scanSections(markdown).length > 0
  ) {
    const warning = formatSecretWarning(scanSections(markdown), 3, "copied");
    const allowed = await ask(
      `An AI tool connected over MCP asked for this text.\n\n${warning}`,
      "Send anyway",
      signal,
    );
    if (!allowed) {
      throw new Error(
        "Blocked: the result looks like it contains a secret and the user did not allow sending it.",
      );
    }
  }
  return markdown;
}

/**
 * The panel's prompts, adjusted for a remote caller: every dialog can time
 * out, and with approval required the diff is always shown first.
 */
function mcpPrompts(
  rootDir: string,
  requireApproval: boolean,
  signal: AbortSignal,
  rewrites: readonly string[] = [],
): WritePrompts {
  const panel = createWritePrompts(rootDir);
  return {
    // Repeating a change is almost always a client retrying; never re-apply.
    confirmReapply: async () => false,
    beforeCommit: () => {
      if (signal.aborted) {
        throw new Error("Cancelled: the MCP client gave up on this request.");
      }
    },
    confirmSuspiciousReplace: (files) =>
      ask(
        `An MCP edit for ${files.join(", ")} contains a "=======" line in its replacement, which usually means a broken block. Apply anyway?`,
        "Apply anyway",
        signal,
      ),
    confirmGitignoreEdits: (paths) =>
      ask(
        `An AI tool connected over MCP wants to modify an ignore file (${paths.join(", ")}). That can expose private files such as .env. Allow it?`,
        "Apply anyway",
        signal,
      ),
    confirmDestructive: async (operations) => {
      if (
        !requireApproval &&
        !config(rootDir).get<boolean>("confirmDestructiveOperations", true)
      ) {
        return true;
      }
      const list = operations
        .slice(0, 8)
        .map((op) =>
          op.kind === "delete"
            ? `delete ${op.path}`
            : `move ${op.path} -> ${op.destination}`,
        )
        .join("\n");
      const more =
        operations.length > 8 ? `\nand ${operations.length - 8} more` : "";
      return ask(
        `An AI tool connected over MCP wants to delete or move files:\n\n${list}${more}`,
        "Apply changes",
        signal,
      );
    },
    shouldPreview: requireApproval
      ? (request) => request.changes.length > 0
      : panel.shouldPreview,
    preview: async (request) => {
      // Everything below is tied to the one preview this call opens, so a
      // late click or a late abort can never decide somebody else's diff.
      let session: number | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cancel = () => {
        if (session !== undefined) {
          cancelPendingPreview(rootDir, session);
        }
      };
      const watcher = onPendingPreviewChange((root, pending) => {
        if (root !== rootDir || !pending || session !== undefined) {
          return;
        }
        session = pendingPreviewSession(rootDir);
        if (signal.aborted) {
          // The client left while the diff tab was still loading.
          queueMicrotask(cancel);
          return;
        }
        if (!requireApproval) {
          return;
        }
        const mine = session;
        // Nobody answered: give up instead of blocking the folder forever.
        timer = setTimeout(cancel, DECISION_TIMEOUT_MS);
        // Say who is asking: the diff tab alone looks like the user's own.
        // One click approves or rejects, so nobody has to find the panel.
        void vscode.window
          .showInformationMessage(
            rewrites.length > 0
              ? `An AI tool wants to REPLACE THE WHOLE FILE: ${rewrites.join(", ")}. Check the diff carefully, then choose.`
              : "An AI tool wants to change files. Review the diff that opened, then choose.",
            "Apply",
            "Reject",
          )
          .then((choice) => {
            if (mine === undefined) {
              return;
            }
            if (choice === "Apply") {
              approvePendingPreview(rootDir, mine);
            } else if (choice === "Reject") {
              cancelPendingPreview(rootDir, mine);
            }
          });
      });
      signal.addEventListener("abort", cancel);
      try {
        const outcome = await panel.preview!(request);
        return signal.aborted ? "cancel" : outcome;
      } finally {
        clearTimeout(timer);
        watcher.dispose();
        signal.removeEventListener("abort", cancel);
      }
    },
  };
}

/** How long a diff may wait for the user before the request is dropped. */
const DECISION_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * Files a block empties or deletes and then writes again. Models do this when a
 * small edit fails, which throws away the file's history in the diff, so the
 * user is told before approving.
 */
function wholeFileRewrites(body: string): string[] {
  // `a.txt`, `./a.txt` and `src/../a.txt` name the same file.
  const key = (file: string) =>
    path.posix.normalize(file.replace(/\\/g, "/")).replace(/^\.\//, "");
  const emptied = new Set<string>();
  const rewritten = new Map<string, string>();
  for (const block of parseDiffBlocks(body)) {
    const id = key(block.file);
    if (block.kind === "clear" || block.kind === "delete") {
      emptied.add(id);
    } else if (block.kind === undefined && emptied.has(id)) {
      rewritten.set(id, block.file);
    }
  }
  return [...rewritten.values()];
}

/**
 * Adds the next step to the errors a model most often gets wrong. The bare
 * message ("No match found") invites a rewrite of the whole file.
 */
function withEditHint(err: unknown, requireApproval = true): Error {
  const error = err instanceof Error ? err : new Error(String(err));
  const text = error.message;
  let hint: string | undefined;
  if (/No match found|matches multiple locations/.test(text)) {
    hint =
      "Read the file again with read_file and copy the SEARCH text exactly from it, with just enough lines to be unique. Do not rewrite the whole file. Nothing was changed.";
  } else if (/already exists/.test(text)) {
    hint =
      "To change an existing file, use a SEARCH/REPLACE block with a short SEARCH from the current content. An empty SEARCH is only for new files.";
  }
  if (
    requireApproval &&
    /preview/i.test(text) &&
    /previewBeforeApply/.test(text)
  ) {
    // The upstream advice is to turn the preview off, which MCP never does
    // while approval is required.
    return new Error(
      "The diff view could not be opened in VS Code, so nothing was changed. Ask the user to bring the VS Code window to the front, then try again.",
    );
  }
  return hint ? new Error(`${text}\n\nHint: ${hint}`) : error;
}

/** Rejects edits to files that execute by themselves (see `isAutoRunPath`). */
async function refuseAutoRunFiles(
  rootDir: string,
  body: string,
): Promise<void> {
  for (const block of parseDiffBlocks(body)) {
    for (const file of [block.file, block.destination]) {
      if (file === undefined) {
        continue;
      }
      // Check the real location too, so a link cannot hide the folder.
      const { realRelPath } = await resolveFile(rootDir, file);
      if (isAutoRunPath(file) || isAutoRunPath(realRelPath)) {
        throw new Error(
          `Not applied: ${file} can run commands automatically. MCP may change it only while reptclip.mcp.requireApproval is on.`,
        );
      }
    }
  }
}

/** A model may send the clipboard form, with its `block-type: write` header. */
function writeBody(changes: string): string {
  let parsed;
  try {
    parsed = parseExecuteBlock(changes);
  } catch (err) {
    // Only a missing header means "bare diff". Any other error (for example
    // two blocks in one message) is real and must not be skipped.
    if (err instanceof Error && err.message === MISSING_HEADER_MESSAGE) {
      return changes;
    }
    throw err;
  }
  if (parsed.blockType !== "write") {
    throw new Error("apply_changes only accepts write operations.");
  }
  return parsed.body;
}

const MCP_INSTRUCTIONS =
  "You are connected over MCP, not through the clipboard. Use the tools (search, outline_file, read_file, apply_changes) instead of Read and Write Blocks. Where the notes below say to read a file with a Read Block, use read_file.";

export function createBackend(rootDir: string, panel: PanelLink): ToolBackend {
  const outlineHashes = new Map<string, string>();
  const outlineProvider = createOutlineProvider();
  // Read on every call so a settings change applies without a restart. These
  // are "machine" settings: a repository cannot grant itself write access.
  const mcpSetting = (name: string, fallback: boolean) =>
    config(rootDir).get<boolean>(`mcp.${name}`, fallback);

  return {
    projectName: path.basename(rootDir),
    writesEnabled: () => mcpSetting("allowWrites", false),

    async projectOverview(signal) {
      const settings = config(rootDir);
      const result = await generateContext(
        rootDir,
        // `diffFormat` is on only so REPTCLIP.md and skills are included; the
        // text below replaces the clipboard instructions, which do not apply.
        { ...defaultUiState(), diffFormat: true },
        settings.get<boolean>("showLineCounts", true),
        MCP_INSTRUCTIONS,
        { overrideGitignore: settings.get("overrideGitignore", false) },
        undefined,
        false,
        settings.get<boolean>("includeProjectInstructions", true),
        "",
        settings.get<boolean>("includeSkills", true),
        settings.get<number>("fileListTokenLimit", 1000),
      );
      return guardSecrets(rootDir, result.markdown, signal);
    },

    async read(command: MoreContextCommand, signal) {
      const settings = config(rootDir);
      const staging = new Map(outlineHashes);
      const result = await runReadCommands(rootDir, [command], {
        grepBatchBytes: settings.get<number>(
          "searchBatchSize",
          4 * 1024 * 1024,
        ),
        grepTimeoutMs: settings.get<number>("searchTimeout", 15_000),
        overrideGitignore: settings.get<boolean>("overrideGitignore", false),
        outlineHashes: staging,
        outlineProvider,
      });
      const text = await guardSecrets(rootDir, result.markdown, signal);
      // Remember outlines only once the client really received them: a
      // blocked or cancelled result must not count as "already seen".
      if (!signal.aborted) {
        for (const [key, value] of staging) {
          if (outlineHashes.get(key) !== value) {
            rememberOutlineHash(outlineHashes, key, value);
          }
        }
      }
      return text;
    },

    async applyChanges(changes, signal) {
      if (!mcpSetting("allowWrites", false)) {
        throw new Error("Writing over MCP is turned off.");
      }
      // Do not queue behind a diff the user is still looking at.
      if (hasPendingPreview(rootDir)) {
        throw new Error(
          "Busy: the user is reviewing another change. Try again later.",
        );
      }
      const body = writeBody(changes);
      const rewrites: string[] = [];
      const requireApproval = mcpSetting("requireApproval", true);
      if (!requireApproval) {
        await refuseAutoRunFiles(rootDir, body);
      }

      panel.writeStarted();
      let landed: string | undefined;
      try {
        await panel.history.ensureHydrated(rootDir);
        rewrites.push(...wholeFileRewrites(body));
        const outcome = await commitWriteBlock(
          rootDir,
          body,
          panel.history,
          mcpPrompts(rootDir, requireApproval, signal, rewrites),
          (result) => {
            landed = `Applied: ${result.modified} modified, ${result.created} created, ${result.deleted} deleted.`;
          },
        );
        if (outcome.kind === "already-applied") {
          return "Nothing changed: this exact edit was already applied.";
        }
        const { modified, created, deleted, fuzzy, editedInPreview } =
          outcome.result;
        // The reviewer can type into the diff before approving, so what landed
        // may differ from what the AI proposed. Say so, or it would build on
        // text that is not in the file.
        const edited = editedInPreview?.length
          ? ` The user edited the proposed text of ${editedInPreview.join(", ")} before applying, so read the file again before editing it further.`
          : "";
        return `Applied: ${modified} modified, ${created} created, ${deleted} deleted${fuzzy ? `, ${fuzzy} fuzzy` : ""}.${edited}`;
      } catch (err) {
        if (landed !== undefined) {
          // The files changed; only the bookkeeping (undo entry, fingerprint)
          // failed. Reporting an error would make the client apply it twice.
          const reason = err instanceof Error ? err.message : String(err);
          return `${landed} The edit is in the files, but saving the undo history failed: ${reason}. Read the files again before editing further.`;
        }
        throw withEditHint(err, mcpSetting("requireApproval", true));
      } finally {
        panel.writeFinished(rootDir);
      }
    },
  };
}
