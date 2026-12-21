// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import type {
  FilePlan,
  PreviewOutcome,
  PreviewRequest,
} from "../../core/diffApplier";

/**
 * Shows a prepared write block as a before/after diff without touching disk.
 *
 * The "after" side is a virtual document, so the proposal exists only in the
 * editor's memory until the caller commits the plans. The multi-file diff
 * editor (`vscode.changes`) is fully enabled in VS Code 1.86; 1.85 shipped it
 * behind `multiDiffEditor.experimental.enabled`
 * (https://code.visualstudio.com/updates/v1_85), so a command that is missing
 * or fails falls back to one `vscode.diff` tab.
 *
 * A decision never holds the write lock forever: an unanswered preview
 * expires, closing its tab cancels, and the decision is taken in the panel or
 * from the status-bar entry, which is the only control while the panel is
 * hidden. "Shown" means a tab exists, not merely that the command resolved —
 * otherwise a host that accepts the command and displays nothing would let a
 * delete through with no diff and no dialog.
 */
const SCHEME = "reptclip-preview";

/** How long to wait for the editor to accept the diff before giving up. */
export const OPEN_TIMEOUT_MS = 10 * 1000;

/** How long the "first of N" confirmation may hold the write lock. */
export const INCOMPLETE_TIMEOUT_MS = 2 * 60 * 1000;

/** How often the editor is asked for the tab while waiting for it. */
export const VISIBLE_POLL_MS = 50;

/** How long to wait for the editor to register the preview tab. */
const VISIBLE_TIMEOUT_MS = 500;

type Pending = {
  resolve: (apply: boolean) => void;
  item: vscode.StatusBarItem;
  session: number;
  title: string;
  /** The plans this preview showed, so an approval can pull edits from them. */
  changes: FilePlan[];
};

/** session -> (uri string -> proposed text) */
const contents = new Map<number, Map<string, string>>();
/** session -> the workspace folder it belongs to */
const sessionRoots = new Map<number, string>();
/** session -> the tab label the preview asked for */
const titles = new Map<number, string>();
/** Sessions whose tab has been observed at least once. */
const seenTabs = new Set<number>();
/** workspace folder -> its newest session (older diffs are dropped) */
const lastSession = new Map<string, number>();
/** workspace folder -> the decision it is waiting on */
const pendings = new Map<string, Pending>();
/** session -> how its decision ended, for late answers */
const outcomes = new Map<number, boolean>();

let sessionId = Date.now();
let provider: vscode.Disposable | undefined;
let tabsListener: vscode.Disposable | undefined;
let statusCommand: vscode.Disposable | undefined;

function settle(rootDir: string, apply: boolean): void {
  const decision = pendings.get(rootDir);
  if (decision === undefined) {
    return;
  }
  pendings.delete(rootDir);
  decision.item.dispose();
  outcomes.set(decision.session, apply);
  if (apply) {
    // Pull back whatever the user typed into the "after" documents now,
    // before they are saved and closed below.
    applyEditedContent(decision.session, decision.changes);
  }
  // Editing an "after" document makes it dirty; closing a dirty document
  // would otherwise pop VS Code's native "Save your changes?" prompt right
  // over our own Apply/Cancel confirmation. `save()` only calls `previewFs`'s
  // `writeFile`, which just rewrites the in-memory proposal — it never
  // touches the real file — so this silently clears the dirty flag whether
  // the edit is being kept (apply) or thrown away (cancel): either way the
  // real file stays untouched until `applyDiffs` commits it, and on cancel
  // the in-memory proposal itself is dropped right after by `releaseSession`.
  void closeAfterSaving(decision.title, decision.session, decision.changes);
  decision.resolve(apply);
  notifyPending(rootDir);
}

/**
 * Clears the dirty flag on every "after" document this session opened, then
 * closes the tab. The save must finish before the close is requested, not
 * merely be started before it: closing a still-dirty document is exactly
 * what triggers the native prompt.
 */
async function closeAfterSaving(
  title: string,
  session: number,
  changes: FilePlan[],
): Promise<void> {
  const saves = changes
    .filter((plan) => !plan.deleted)
    .map((plan) => {
      const uriString = virtualUri(session, "after", plan.relPath).toString();
      return vscode.workspace.textDocuments.find(
        (candidate) => candidate.uri.toString() === uriString,
      );
    })
    .filter((doc): doc is vscode.TextDocument => doc?.isDirty === true)
    .map((doc) => doc.save());
  if (saves.length > 0) {
    await Promise.allSettled(saves);
  }
  closePreviewTab(title, session);
}

function solePendingRoot(): string | undefined {
  if (pendings.size !== 1) {
    return undefined;
  }
  return pendings.keys().next().value;
}

/** What to tell a user whose answer arrived after the preview had ended. */
function lateAnswerMessage(session: number): string {
  return outcomes.get(session) === true
    ? "This preview was already approved."
    : "This preview was already cancelled.";
}

/**
 * The input shape of a single diff, a text multi-diff tab, and a plain
 * text editor (`TabInputText`). Editing the "after" side can leave it open
 * as its own standalone tab, separate from the diff tab; without matching
 * `uri` here, that tab survives `closePreviewTab` and is left pointing at a
 * session whose virtual content is about to be released, which VS Code then
 * shows as the file having been deleted.
 */
type PreviewTabInput = {
  original?: vscode.Uri;
  modified?: vscode.Uri;
  textDiffs?: Array<{ original?: vscode.Uri; modified?: vscode.Uri }>;
  uri?: vscode.Uri;
};

/** Whether the running host is at least 1.<minor>. */
function versionAtLeast(minor: number): boolean {
  const [major = 0, current = 0] = (vscode.version ?? "0.0.0")
    .split(".")
    .map((part) => Number(part));
  return major > 1 || (major === 1 && current >= minor);
}

function uriIsSession(uri: vscode.Uri | undefined, session: number): boolean {
  return uri?.scheme === SCHEME && Number(uri.authority) === session;
}

/**
 * Whether a tab shows this session's proposal.
 *
 * From 1.88 a multi-diff tab exposes `input.textDiffs`, and each entry carries
 * the before/after URIs, so the session in the authority is the proof and the
 * localized label is irrelevant. A single diff also carries
 * original/modified. On 1.85-1.87 a multi-diff tab has no input at all, so the
 * title is the only artifact: match its prefix (the suffix is localized,
 * including the separator and the position of the count) and reject only a
 * zero count, which means the resources are not attached yet.
 */
function tabShowsSession(
  tab: vscode.Tab,
  title: string,
  session: number,
): boolean {
  const input = tab.input as PreviewTabInput | undefined;
  const diffs = input?.textDiffs;
  if (Array.isArray(diffs)) {
    return diffs.some(
      (diff) =>
        uriIsSession(diff?.original, session) ||
        uriIsSession(diff?.modified, session),
    );
  }
  if (
    uriIsSession(input?.original, session) ||
    uriIsSession(input?.modified, session) ||
    uriIsSession(input?.uri, session)
  ) {
    return true;
  }
  if (versionAtLeast(88)) {
    // The host can report the input; a tab without it (including the bare
    // title before resources attach) is not proof that a diff was rendered.
    return false;
  }
  if (!tab.label.startsWith(title)) {
    return false;
  }
  // The legacy label is the echoed title plus a localized " (N files)"; a
  // bare title is the transient before resources attach, and the echoed string
  // alone proves nothing. Require a count and reject only a zero count.
  const rest = tab.label.slice(title.length);
  return /\d/.test(rest) && !/(?:^|\D)0(?=\D|$)/.test(rest);
}

/**
 * Whether this session's preview tab is actually in the editor. The command
 * resolving is not proof: a host can accept `vscode.changes` and show nothing.
 * A tab left over from an earlier preview must not count, so the URI match
 * also checks the session in the authority. When the tab API is missing, what
 * was shown cannot be proved, so the preview refuses.
 */
function previewIsVisible(title: string, session: number): boolean {
  const groups = vscode.window.tabGroups?.all;
  if (groups === undefined) {
    // The floor (1.85) has tabGroups. Without it there is no way to prove the
    // preview was shown, so fail closed rather than write blind.
    return false;
  }
  return groups.some((group) =>
    group.tabs.some((tab) => tabShowsSession(tab, title, session)),
  );
}

/** Closes this preview's tab, if the editor has one. */
function closePreviewTab(title: string, session: number): void {
  const tabGroups = vscode.window.tabGroups;
  if (tabGroups === undefined || typeof tabGroups.close !== "function") {
    return;
  }
  const tabs = tabGroups.all
    .flatMap((group) => group.tabs)
    .filter((tab) => tabShowsSession(tab, title, session));
  if (tabs.length > 0) {
    void Promise.resolve(tabGroups.close(tabs, true)).catch(() => undefined);
  }
}

/**
 * The multi-file diff editor is fully enabled in 1.86. On 1.85 it is behind an
 * experimental flag, so use the single-diff fallback there instead of relying
 * on what the gated command does.
 */
function supportsMultiDiff(): boolean {
  return versionAtLeast(86);
}

/** Waits briefly for the editor to register the tab the command opened. */
async function waitForVisible(
  title: string,
  session: number,
  timeoutMs: number,
): Promise<boolean> {
  if (previewIsVisible(title, session)) {
    return true;
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // Not unref'd: this promise is awaited, so the timer is the only thing that
    // can resolve it. An unref'd timer lets the event loop drain, and the await
    // is then pending forever instead of settling after 50 ms.
    await new Promise<void>((resolve) => {
      setTimeout(resolve, VISIBLE_POLL_MS);
    });
    if (previewIsVisible(title, session)) {
      return true;
    }
  }
  return false;
}

/** Drops the session's proposal once its tab is gone and no decision waits. */
function releaseSession(session: number): void {
  const root = sessionRoots.get(session);
  if (root !== undefined && pendings.has(root)) {
    return;
  }
  contents.delete(session);
  sessionRoots.delete(session);
  titles.delete(session);
  seenTabs.delete(session);
}

/** Fires when a proposal's text changes, i.e. when `writeFile` runs. */
const fsChangeEmitter = new vscode.EventEmitter<vscode.FileChangeEvent[]>();

/**
 * Serves the proposed "before"/"after" text as an editable virtual file. A
 * `TextDocumentContentProvider` (the previous bridge) is always read-only, so
 * the diff editor's modified side refused typing; a `FileSystemProvider` with
 * a working `writeFile` is what makes it editable. Nothing here touches disk:
 * `writeFile` only updates the in-memory proposal, and `showPreview` reads the
 * edited text back out of the open "after" document once the user approves.
 * The "before" side stays read-only (`FilePermission.Readonly`), since it is
 * the original being compared against, not something to edit.
 */
const previewFs: vscode.FileSystemProvider = {
  onDidChangeFile: fsChangeEmitter.event,
  watch(): vscode.Disposable {
    return new vscode.Disposable(() => undefined);
  },
  stat(uri: vscode.Uri): vscode.FileStat {
    const text = contents.get(Number(uri.authority))?.get(uri.toString());
    if (text === undefined) {
      throw vscode.FileSystemError.FileNotFound(uri);
    }
    const now = Date.now();
    return {
      type: vscode.FileType.File,
      ctime: now,
      mtime: now,
      size: Buffer.byteLength(text, "utf8"),
      permissions: uri.path.startsWith("/before/")
        ? vscode.FilePermission.Readonly
        : undefined,
    };
  },
  readDirectory(): [string, vscode.FileType][] {
    return [];
  },
  createDirectory(): void {
    throw vscode.FileSystemError.NoPermissions();
  },
  readFile(uri: vscode.Uri): Uint8Array {
    const text = contents.get(Number(uri.authority))?.get(uri.toString());
    if (text === undefined) {
      throw vscode.FileSystemError.FileNotFound(uri);
    }
    return Buffer.from(text, "utf8");
  },
  writeFile(uri: vscode.Uri, content: Uint8Array): void {
    if (uri.path.startsWith("/before/")) {
      throw vscode.FileSystemError.NoPermissions(uri);
    }
    const map = contents.get(Number(uri.authority));
    if (map === undefined) {
      throw vscode.FileSystemError.FileNotFound(uri);
    }
    map.set(uri.toString(), Buffer.from(content).toString("utf8"));
    fsChangeEmitter.fire([{ type: vscode.FileChangeType.Changed, uri }]);
  },
  delete(): void {
    throw vscode.FileSystemError.NoPermissions();
  },
  rename(): void {
    throw vscode.FileSystemError.NoPermissions();
  },
};

function ensureBridge(): void {
  if (provider === undefined) {
    provider = vscode.workspace.registerFileSystemProvider(SCHEME, previewFs, {
      isCaseSensitive: true,
    });
  }

  if (
    tabsListener === undefined &&
    vscode.window.tabGroups?.onDidChangeTabs !== undefined
  ) {
    tabsListener = vscode.window.tabGroups.onDidChangeTabs(() => {
      for (const [session, title] of [...titles]) {
        if (previewIsVisible(title, session)) {
          seenTabs.add(session);
          continue;
        }
        if (!seenTabs.has(session)) {
          // The tab has not appeared yet; the open path handles that case.
          continue;
        }
        const root = sessionRoots.get(session);
        if (root !== undefined && lastSession.get(root) === session) {
          settle(root, false);
        }
        releaseSession(session);
      }
    });
  }

  if (statusCommand === undefined) {
    statusCommand = vscode.commands.registerCommand(
      "reptclip.applyPendingPreview",
      async (rootArg?: unknown, sessionArg?: unknown) => {
        const root = typeof rootArg === "string" ? rootArg : solePendingRoot();
        if (root === undefined || !pendings.has(root)) {
          return;
        }
        if (
          typeof sessionArg === "number" &&
          lastSession.get(root) !== sessionArg
        ) {
          // A stale status item from a preview that already settled.
          return;
        }
        const current = pendings.get(root);
        if (current === undefined) {
          return;
        }
        const answer = await vscode.window.showWarningMessage(
          `Apply the changes shown in "${current.title}"?`,
          { modal: true },
          "Apply",
          "Cancel",
        );
        if (answer !== "Apply" && answer !== "Cancel") {
          return;
        }
        if (pendings.get(root) === current) {
          settle(root, answer === "Apply");
        } else if (!pendings.has(root)) {
          // The watchdog fired while the modal was open.
          void vscode.window.showInformationMessage(
            lateAnswerMessage(current.session),
          );
        }
      },
    );
  }
}

function virtualUri(
  session: number,
  side: "before" | "after",
  relPath: string,
): vscode.Uri {
  return vscode.Uri.from({
    scheme: SCHEME,
    authority: String(session),
    path: `/${side}/${relPath}`,
  });
}

/**
 * Pulls each plan's content back from its "after" document, for whichever
 * plans the user actually edited there. Mutates `plan.content` in place: the
 * plans passed in are the same objects `applyDiffs` will commit, so an edited
 * file is written exactly as the user left it, not as the diff's own REPLACE
 * text. A deleted file's "after" side is an intentionally empty document, not
 * something to resurrect edits from, so deletions are skipped.
 */
function applyEditedContent(session: number, changes: FilePlan[]): void {
  for (const plan of changes) {
    if (plan.deleted) {
      continue;
    }
    const uriString = virtualUri(session, "after", plan.relPath).toString();
    const doc = vscode.workspace.textDocuments.find(
      (candidate) => candidate.uri.toString() === uriString,
    );
    if (doc === undefined) {
      continue;
    }
    const edited = doc.getText();
    if (edited !== plan.content) {
      plan.content = edited;
    }
  }
}

type Opened = "all" | "first" | "none";

async function openFirst(
  title: string,
  entries: Array<[vscode.Uri, vscode.Uri, vscode.Uri]>,
): Promise<Opened> {
  const first = entries[0];
  if (first === undefined) {
    return "none";
  }
  try {
    await vscode.commands.executeCommand(
      "vscode.diff",
      first[1],
      first[2],
      title,
    );
    return "first";
  } catch {
    return "none";
  }
}

async function openChanges(
  title: string,
  entries: Array<[vscode.Uri, vscode.Uri, vscode.Uri]>,
): Promise<Opened> {
  if (!supportsMultiDiff()) {
    // 1.85 has the multi-diff editor behind an experimental flag; show one
    // diff and let the destructive dialog cover the rest.
    return openFirst(title, entries);
  }
  try {
    await vscode.commands.executeCommand("vscode.changes", title, entries);
    return "all";
  } catch {
    return openFirst(title, entries);
  }
}

/** Whether this folder has a preview waiting for a decision. */
export function hasPendingPreview(rootDir: string): boolean {
  return pendings.has(rootDir);
}

/** The session of this folder's pending preview, if one is waiting. */
export function pendingPreviewSession(rootDir: string): number | undefined {
  return pendings.get(rootDir)?.session;
}

/**
 * Applies the pending preview here, exactly as the panel's Apply action does.
 * A caller that holds an older notification passes the `session` it was shown
 * for, so a stale click cannot decide a later preview.
 */
export function approvePendingPreview(
  rootDir: string,
  session?: number,
): boolean {
  const pending = pendings.get(rootDir);
  if (
    pending === undefined ||
    (session !== undefined && pending.session !== session)
  ) {
    return false;
  }
  settle(rootDir, true);
  return true;
}

/**
 * Cancels the pending preview, e.g. when the caller that asked for it left.
 * With `session`, only that preview is cancelled.
 */
export function cancelPendingPreview(rootDir: string, session?: number): void {
  const pending = pendings.get(rootDir);
  if (session !== undefined && pending?.session !== session) {
    return;
  }
  settle(rootDir, false);
}

/**
 * Approves all pending previews at once. Called by the clipboard watcher
 * when it detects the auto-apply marker.
 */
export function approveAllPendingPreviews(): void {
  for (const [root] of [...pendings]) {
    settle(root, true);
  }
}

type PendingListener = (rootDir: string, pending: boolean) => void;
const pendingListeners = new Set<PendingListener>();

/** Tells the host UI when a preview opens or settles. */
export function onPendingPreviewChange(listener: PendingListener): {
  dispose(): void;
} {
  pendingListeners.add(listener);
  return {
    dispose: () => {
      pendingListeners.delete(listener);
    },
  };
}

function notifyPending(rootDir: string): void {
  const pending = pendings.has(rootDir);
  for (const listener of [...pendingListeners]) {
    listener(rootDir, pending);
  }
}

/** Clears the preview state; called when the extension deactivates. */
export function disposePreview(): void {
  for (const root of [...pendings.keys()]) {
    settle(root, false);
  }
  provider?.dispose();
  tabsListener?.dispose();
  statusCommand?.dispose();
  provider = undefined;
  tabsListener = undefined;
  statusCommand = undefined;
  contents.clear();
  sessionRoots.clear();
  titles.clear();
  seenTabs.clear();
  lastSession.clear();
  outcomes.clear();
  // A restored tab from the previous host must not match a new session, so
  // the next id is always larger than any id this host has used.
  sessionId = Math.max(Date.now(), sessionId + 1);
}

export async function showPreview(
  rootDir: string,
  request: PreviewRequest,
): Promise<PreviewOutcome> {
  // The actual plans, not a copy: an approval pulls edited text from their
  // "after" documents straight into `plan.content` (see `settle`), which is
  // what `applyDiffs` commits, so a file the user adjusted in the diff editor
  // is applied exactly as left.
  const changes = request.changes;
  if (changes.length === 0) {
    return "cancel";
  }

  ensureBridge();
  sessionId += 1;
  const session = sessionId;
  // A newer preview owns this folder now. Settle the older decision before
  // its state is dropped, so a failed open cannot orphan it.
  const existing = pendings.get(rootDir);
  if (existing !== undefined) {
    settle(rootDir, false);
  }
  const proposed = new Map<string, string>();
  contents.set(session, proposed);
  sessionRoots.set(session, rootDir);
  const previous = lastSession.get(rootDir);
  lastSession.set(rootDir, session);
  if (previous !== undefined) {
    // Only this folder's previous diff is dropped; another folder's preview
    // must stay readable while its own decision is pending.
    contents.delete(previous);
    sessionRoots.delete(previous);
    titles.delete(previous);
    seenTabs.delete(previous);
    outcomes.delete(previous);
  }

  const entries: Array<[vscode.Uri, vscode.Uri, vscode.Uri]> = [];
  for (const plan of changes) {
    // Both sides are virtual. The left is `plan.original`, which is the dirty
    // buffer's text when the editor has unsaved changes; using the file URI
    // would show the disk copy and misrepresent what the plan will change.
    const before = virtualUri(session, "before", plan.relPath);
    const after = virtualUri(session, "after", plan.relPath);

    proposed.set(before.toString(), plan.original ?? "");
    proposed.set(after.toString(), plan.deleted ? "" : plan.content);

    entries.push([vscode.Uri.file(plan.absPath), before, after]);
  }

  const count = changes.length;
  const label = `${count} changed file${count === 1 ? "" : "s"}`;
  const failedCount = request.failed.length;
  const title = `ReptClip: ${label} (#${session})`;
  titles.set(session, title);
  const openPromise = openChanges(title, entries);
  let timedOut = false;
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  const opened = await Promise.race([
    openPromise,
    new Promise<Opened>((resolve) => {
      openTimer = setTimeout(() => {
        timedOut = true;
        resolve("none");
      }, OPEN_TIMEOUT_MS);
      openTimer.unref?.();
    }),
  ]);
  if (openTimer !== undefined) {
    clearTimeout(openTimer);
  }

  const visible =
    opened === "none"
      ? false
      : await waitForVisible(title, session, VISIBLE_TIMEOUT_MS);
  if (!visible) {
    // Nothing was shown, so there is nothing to approve. Close a tab that
    // opened with an unrecognized label (the empty shell), and free the
    // proposal: no late tab can still be accepted.
    closePreviewTab(title, session);
    if (timedOut) {
      // The abandoned command may still finish and open an editor; close it
      // when it does instead of leaving an empty diff behind.
      void openPromise.then(
        () => closePreviewTab(title, session),
        () => undefined,
      );
    }
    releaseSession(session);
    if (lastSession.get(rootDir) === session) {
      lastSession.delete(rootDir);
    }
    throw new Error(
      "The preview could not be opened, so nothing was applied. " +
        'Set reptclip.previewBeforeApply to "never" to apply without a preview.',
    );
  }
  seenTabs.add(session);

  const decision = new Promise<boolean>((resolve) => {
    const item = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Left,
      100,
    );
    const failureSuffix =
      failedCount > 0
        ? ` — ${failedCount} command${failedCount === 1 ? "" : "s"} failed`
        : "";
    item.text = `$(diff) ReptClip: review ${label}${failureSuffix}`;
    item.tooltip =
      failedCount > 0
        ? `Review the diff, then click to apply or cancel. ${failedCount} command${failedCount === 1 ? "" : "s"} failed and will be copied to the clipboard after applying.`
        : "Review the diff, then click to apply or cancel";
    item.command = {
      title: "Apply or cancel the preview",
      command: "reptclip.applyPendingPreview",
      arguments: [rootDir, session],
    };
    item.show();

    pendings.set(rootDir, {
      resolve,
      item,
      session,
      title,
      changes,
    });
    notifyPending(rootDir);
  });

  // The tab may have been closed between the visibility check and the pending
  // registration; that cancel would otherwise be lost.
  if (!previewIsVisible(title, session)) {
    settle(rootDir, false);
  }

  // The panel and the status bar are the decision surfaces; a toast would
  // duplicate the Apply action the webview already shows.
  const approved = await decision;
  if (!approved) {
    return "cancel";
  }

  if (opened !== "all" && count > 1) {
    // The fallback showed only the first file. Name the files that were not
    // shown and bound the wait: this dialog sits inside the write lock.
    const unseen = changes
      .slice(1, 9)
      .map((plan) => plan.relPath)
      .join("\n");
    const more = count > 9 ? `\nand ${count - 9} more` : "";
    let incompleteTimer: ReturnType<typeof setTimeout> | undefined;
    const answer = await Promise.race([
      vscode.window.showWarningMessage(
        `Only the first of ${count} changed files could be shown.\n\nNot shown:\n${unseen}${more}\n\nApply all ${count} files anyway?`,
        { modal: true },
        "Apply all",
        "Cancel",
      ),
      new Promise<undefined>((resolve) => {
        incompleteTimer = setTimeout(
          () => resolve(undefined),
          INCOMPLETE_TIMEOUT_MS,
        );
        incompleteTimer.unref?.();
      }),
    ]);
    if (incompleteTimer !== undefined) {
      clearTimeout(incompleteTimer);
    }
    if (answer !== "Apply all") {
      return "cancel";
    }
  }

  return opened === "all" ? "apply" : "incomplete";
}
