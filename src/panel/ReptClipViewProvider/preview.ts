// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import type { PreviewOutcome, PreviewRequest } from "../../core/diffApplier";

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
 * expires, closing its tab cancels, and a dismissed notification is not a
 * decision. "Shown" means a tab exists, not merely that the command resolved —
 * otherwise a host that accepts the command and displays nothing would let a
 * delete through with no diff and no dialog. The status-bar entry is the
 * reliable control because notification toasts can be hidden by Do Not
 * Disturb.
 */
const SCHEME = "reptclip-preview";

/** How long an unanswered preview may hold the write lock. */
export const PREVIEW_TIMEOUT_MS = 5 * 60 * 1000;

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
  timer: ReturnType<typeof setTimeout>;
  item: vscode.StatusBarItem;
  session: number;
  title: string;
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
  clearTimeout(decision.timer);
  decision.item.dispose();
  outcomes.set(decision.session, apply);
  closePreviewTab(decision.title, decision.session);
  decision.resolve(apply);
  notifyPending(rootDir);
}

function armTimeout(
  rootDir: string,
  session: number,
): ReturnType<typeof setTimeout> {
  const timer = setTimeout(() => {
    if (lastSession.get(rootDir) === session) {
      settle(rootDir, false);
    }
  }, PREVIEW_TIMEOUT_MS);
  timer.unref?.();
  return timer;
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

/** The input shape of a single diff and of a text multi-diff tab. */
type PreviewTabInput = {
  original?: vscode.Uri;
  modified?: vscode.Uri;
  textDiffs?: Array<{ original?: vscode.Uri; modified?: vscode.Uri }>;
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
    uriIsSession(input?.modified, session)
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

function ensureBridge(): void {
  if (provider === undefined) {
    provider = vscode.workspace.registerTextDocumentContentProvider(SCHEME, {
      provideTextDocumentContent(uri: vscode.Uri): string {
        return contents.get(Number(uri.authority))?.get(uri.toString()) ?? "";
      },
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
        const root =
          typeof rootArg === "string" ? rootArg : solePendingRoot();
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

/** Applies the pending preview here, exactly as the Apply button does. */
export function approvePendingPreview(rootDir: string): boolean {
  if (!pendings.has(rootDir)) {
    return false;
  }
  settle(rootDir, true);
  return true;
}

type PendingListener = (rootDir: string, pending: boolean) => void;
const pendingListeners = new Set<PendingListener>();

/** Tells the host UI when a preview opens or settles. */
export function onPendingPreviewChange(
  listener: PendingListener,
): { dispose(): void } {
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
  // A copy, so the host can only read what the core plans to write.
  const changes = request.changes.map((plan) => ({ ...plan }));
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
    item.text = `$(diff) ReptClip: review ${label}`;
    item.tooltip = "Review the diff, then click to apply or cancel";
    item.command = {
      title: "Apply or cancel the preview",
      command: "reptclip.applyPendingPreview",
      arguments: [rootDir, session],
    };
    item.show();

    pendings.set(rootDir, {
      resolve,
      timer: armTimeout(rootDir, session),
      item,
      session,
      title,
    });
    notifyPending(rootDir);
  });

  // The tab may have been closed between the visibility check and the pending
  // registration; that cancel would otherwise be lost.
  if (!previewIsVisible(title, session)) {
    settle(rootDir, false);
  }

  const hint =
    opened === "all"
      ? "Review the diff, then apply"
      : `Review the diff (showing the first of ${count} files), then apply`;

  // A dismissal is not a decision: Do Not Disturb hides the toast, and the
  // user may still act from the status bar. The await is deliberately not on
  // this promise: a hidden notification can stay pending forever, and the
  // timeout / status bar must still win.
  void vscode.window
    .showInformationMessage(`${hint} ${label}?`, "Apply", "Cancel")
    .then(
      (value) => {
        if (value !== "Apply" && value !== "Cancel") {
          return;
        }
        // A late answer to an older preview must not decide a newer one.
        if (lastSession.get(rootDir) !== session) {
          return;
        }
        if (pendings.has(rootDir)) {
          settle(rootDir, value === "Apply");
        } else {
          void vscode.window.showInformationMessage(
            lateAnswerMessage(session),
          );
        }
      },
      () => undefined,
    );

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
