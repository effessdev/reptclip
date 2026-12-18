// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";

/**
 * The preview must never hold the write lock on an undecided human. These
 * tests drive the real module with a fake editor: no answer, a dismissed
 * toast, a closed diff, a timeout, and two workspace folders at once.
 */

const originalLoad = (Module as any)._load;

let warningAnswers: (string | undefined)[] = [];
let changesCalls: Array<{ title: string; entries: any[] }> = [];
const providers = new Map<string, any>();
let statusItems: any[] = [];
const commands = new Map<string, (...args: any[]) => unknown>();
let textDocuments: any[] = [];
let tabs: any[] = [];
let tabListeners: Array<() => void> = [];
let warnings: string[] = [];
let tabGroupsAvailable = true;
let hangWarnings = false;
let appVersion = "1.99.0";
let failCommands = false;
let failChanges = false;
let silentChanges = false;
let hangCommands = false;
/** The editor's localized "N files" suffix, reproduced by the fake. */
let countLabel = (count: number) => `${count} files`;

/** Whether this fake host reports `input.textDiffs` (1.88 and later). */
function reportsTextDiffs(): boolean {
  const [major = 0, minor = 0] = appVersion.split(".").map(Number);
  return major > 1 || (major === 1 && minor >= 88);
}

const fakeVscode: any = {
  get version() {
    return appVersion;
  },
  Uri: {
    file: (fsPath: string) => ({
      scheme: "file",
      authority: "",
      fsPath,
      path: fsPath,
      toString: () => fsPath,
    }),
    from: (components: any) => {
      const text = `${components.scheme}://${components.authority}${components.path}`;
      return {
        scheme: components.scheme,
        authority: components.authority,
        fsPath: components.path,
        path: components.path,
        toString: () => text,
      };
    },
  },
  StatusBarAlignment: { Left: 1, Right: 2 },
  EventEmitter: class {
    listeners: Array<(e: any) => void> = [];
    event = (listener: (e: any) => void) => {
      this.listeners.push(listener);
      return { dispose: () => undefined };
    };
    fire(e: any) {
      this.listeners.forEach((listener) => listener(e));
    }
  },
  FileSystemError: {
    FileNotFound: (uri?: any) =>
      new Error(`FileNotFound: ${uri?.toString?.() ?? ""}`),
    NoPermissions: (uri?: any) =>
      new Error(`NoPermissions: ${uri?.toString?.() ?? ""}`),
  },
  FilePermission: { Readonly: 1 },
  FileType: { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 },
  workspace: {
    get textDocuments() {
      return textDocuments;
    },
    registerTextDocumentContentProvider(scheme: string, provider: any) {
      providers.set(scheme, provider);
      return { dispose: () => providers.delete(scheme) };
    },
    registerFileSystemProvider(scheme: string, provider: any) {
      providers.set(scheme, provider);
      return { dispose: () => providers.delete(scheme) };
    },
  },
  commands: {
    registerCommand(id: string, handler: (...args: any[]) => unknown) {
      commands.set(id, handler);
      return { dispose: () => commands.delete(id) };
    },
    async executeCommand(command: string, ...args: any[]) {
      if (hangCommands) {
        return new Promise(() => undefined);
      }
      if (failCommands) {
        throw new Error(`command not found: ${command}`);
      }
      if (failChanges && command === "vscode.changes") {
        throw new Error("command not found: vscode.changes");
      }
      if (command === "vscode.changes") {
        const entries = args[1] as Array<[unknown, any, any]>;
        changesCalls.push({ title: args[0], entries });
        if (!silentChanges) {
          const count = entries.length;
          // The editor appends a localized count; from 1.92 the tab also
          // exposes the before/after URIs, which is the locale-free proof.
          tabs.push({
            label: `${args[0]} (${countLabel(count)})`,
            input: reportsTextDiffs()
              ? {
                  textDiffs: entries.map(([, before, after]) => ({
                    original: before,
                    modified: after,
                  })),
                }
              : {},
          });
        }
      } else if (command === "vscode.diff") {
        if (!silentChanges) {
          tabs.push({
            label: args[2],
            input: { original: args[0], modified: args[1] },
          });
        }
      }
      return undefined;
    },
  },
  window: {
    get tabGroups() {
      if (!tabGroupsAvailable) {
        return undefined;
      }
      return {
        get all() {
          return [{ tabs }];
        },
        onDidChangeTabs(listener: () => void) {
          tabListeners.push(listener);
          return { dispose: () => undefined };
        },
        close(tabsToClose: any[]) {
          const closing = new Set(tabsToClose);
          tabs = tabs.filter((tab) => !closing.has(tab));
          tabListeners.forEach((listener) => listener());
          return Promise.resolve(true);
        },
      };
    },
    createStatusBarItem() {
      const item: any = {
        text: "",
        tooltip: "",
        command: undefined,
        disposed: false,
        show: () => undefined,
        hide: () => undefined,
        dispose: () => {
          item.disposed = true;
        },
      };
      statusItems.push(item);
      return item;
    },
    showInformationMessage() {
      // Only a late status-bar answer reaches this; the preview itself is
      // decided in the panel.
      return Promise.resolve(undefined);
    },
    showWarningMessage(message: string) {
      warnings.push(message);
      if (hangWarnings) {
        return new Promise<undefined>(() => undefined);
      }
      return Promise.resolve(warningAnswers.shift());
    },
  },
};

(Module as any)._load = function (
  request: string,
  parent: unknown,
  isMain: boolean,
) {
  if (request === "vscode") {
    return fakeVscode;
  }
  return originalLoad.call(this, request, parent, isMain);
};

test.after(() => {
  (Module as any)._load = originalLoad;
});

const {
  showPreview,
  disposePreview,
  hasPendingPreview,
  approvePendingPreview,
  onPendingPreviewChange,
  OPEN_TIMEOUT_MS,
  INCOMPLETE_TIMEOUT_MS,
  VISIBLE_POLL_MS,
} = require("./preview") as typeof import("./preview");

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function request(
  relPath = "a.txt",
  content = "two\n",
  original = "one\n",
): any {
  return {
    changes: [
      {
        absPath: `C:/workspace/${relPath}`,
        relPath,
        existed: true,
        original,
        content,
        deleted: false,
      },
    ],
    fuzzy: 0,
    destructive: [],
  };
}

const afterUri = (index: number) => changesCalls[index].entries[0][2];

/** Closing a diff tab is the panel's cancel path. */
function closeTab(index = 0): void {
  const target = tabs[index];
  tabs = tabs.filter((tab) => tab !== target);
  tabListeners.forEach((listener) => listener());
}

test.afterEach(() => {
  disposePreview();
  warningAnswers = [];
  changesCalls = [];
  statusItems = [];
  commands.clear();
  tabs = [];
  tabListeners = [];
  warnings = [];
  tabGroupsAvailable = true;
  hangWarnings = false;
  textDocuments = [];
  appVersion = "1.99.0";
  failCommands = false;
  failChanges = false;
  silentChanges = false;
  hangCommands = false;
  countLabel = (count) => `${count} files`;
});

test("the before side is the plan's original, not the disk copy", async () => {
  const decision = showPreview(
    "C:/workspace",
    request("a.txt", "proposal\n", "dirty buffer\n"),
  );
  await flush();

  const provider = providers.get("reptclip-preview")!;
  const before = changesCalls[0].entries[0][1];
  assert.equal(
    Buffer.from(provider.readFile(before)).toString("utf8"),
    "dirty buffer\n",
  );

  closeTab();
  await decision;
});

test("a preview waits for the panel or the status bar", async () => {
  const decision = showPreview("C:/workspace", request());
  await flush();

  // Nothing decides it on its own: the status-bar control is the way out.
  assert.equal(statusItems[0].disposed, false);
  warningAnswers.push("Apply");
  await commands.get("reptclip.applyPendingPreview")!(
    "C:/workspace",
    Number(afterUri(0).authority),
  );
  assert.equal(await decision, "apply");
  assert.match(warnings[0] ?? "", /ReptClip: 1 changed file/);
});

test("the host learns when a preview waits and can apply it", async () => {
  const changes: Array<[string, boolean]> = [];
  const subscription = onPendingPreviewChange((root, pending) =>
    changes.push([root, pending]),
  );
  try {
    assert.equal(hasPendingPreview("C:/workspace"), false);

    const decision = showPreview("C:/workspace", request());
    await flush();
    assert.deepEqual(changes.at(-1), ["C:/workspace", true]);
    assert.equal(hasPendingPreview("C:/workspace"), true);

    assert.equal(approvePendingPreview("C:/workspace"), true);
    assert.equal(await decision, "apply");
    assert.deepEqual(changes.at(-1), ["C:/workspace", false]);
    assert.equal(hasPendingPreview("C:/workspace"), false);
    assert.equal(
      approvePendingPreview("C:/workspace"),
      false,
      "nothing waits after the decision",
    );
  } finally {
    subscription.dispose();
  }
});

test(
  "closing the preview tab cancels the write",
  { timeout: 10_000 },
  async () => {
    const decision = showPreview("C:/workspace", request());
    await flush();
    assert.equal(tabs.length, 1);

    tabs = [];
    tabListeners.forEach((listener) => listener());

    assert.equal(await decision, "cancel");
  },
);

test("another tab's change does not cancel the preview", async () => {
  const decision = showPreview("C:/workspace", request());
  await flush();

  tabs.push({ label: "unrelated.ts", input: {} });
  tabListeners.forEach((listener) => listener());

  assert.equal(statusItems[0].disposed, false);
  warningAnswers.push("Cancel");
  await commands.get("reptclip.applyPendingPreview")!(
    "C:/workspace",
    Number(afterUri(0).authority),
  );
  assert.equal(await decision, "cancel");
});

test("a command that resolves without a tab is not 'shown'", async () => {
  silentChanges = true;

  await assert.rejects(
    () => showPreview("C:/workspace", request()),
    /could not be opened/,
  );
});

test("the visibility poll keeps its timer referenced", async () => {
  silentChanges = true;
  const realSetTimeout = globalThis.setTimeout;
  const timers: Array<{ ms: number | undefined; referenced: boolean }> = [];
  globalThis.setTimeout = ((fn: () => void, ms?: number) => {
    const handle = realSetTimeout(fn, ms);
    // Read the reference count one macrotask later: the poll does
    // `setTimeout(...)` and `unref()` in the same synchronous step, and a
    // timer that already fired reports hasRef() === false for a different
    // reason, so the state is sampled while the timer is still pending. A
    // macrotask also sees a deferred `unref()` queued behind the call.
    setImmediate(() => timers.push({ ms, referenced: handle.hasRef() }));
    return handle;
  }) as any;
  try {
    await assert.rejects(
      () => showPreview("C:/workspace", request()),
      /could not be opened/,
    );
  } finally {
    globalThis.setTimeout = realSetTimeout;
  }

  // An unref'd timer does not keep the loop alive, so the 50 ms step it is
  // supposed to resolve can never settle: that is how the Node 22 job failed
  // while Node 24 passed. A reference count of zero is the defect itself.
  const poll = timers.filter((timer) => timer.ms === VISIBLE_POLL_MS);
  assert.ok(poll.length > 0, "the poll must set a timer");
  for (const timer of poll) {
    assert.equal(timer.referenced, true, "the poll timer must keep the loop");
  }
});

test(
  "a tab from an earlier preview cannot count as this one's",
  { timeout: 10_000 },
  async () => {
    tabs.push({
      label: "ReptClip: old (#999999)",
      input: { modified: { scheme: "reptclip-preview", authority: "999999" } },
    });
    silentChanges = true;

    await assert.rejects(
      () => showPreview("C:/workspace", request()),
      /could not be opened/,
    );
  },
);

test("1.85 uses the single-diff fallback", async () => {
  appVersion = "1.85.0";
  const decision = showPreview("C:/workspace", request());
  await flush();

  assert.equal(changesCalls.length, 0);
  assert.equal(tabs.length, 1);
  assert.equal(approvePendingPreview("C:/workspace"), true);

  assert.equal(await decision, "incomplete");
});

test("1.86 uses the multi-file diff", async () => {
  appVersion = "1.86.0";
  const decision = showPreview("C:/workspace", request());
  await flush();

  assert.equal(changesCalls.length, 1);
  assert.equal(tabs.length, 1);
  assert.equal(approvePendingPreview("C:/workspace"), true);

  assert.equal(await decision, "apply");
});

test("a multi-diff tab with its file count counts as shown", async () => {
  const multi = request("a.txt", "A\n");
  multi.changes.push({
    absPath: "C:/workspace/b.txt",
    relPath: "b.txt",
    existed: true,
    original: "B\n",
    content: "B2\n",
    deleted: false,
  });

  const decision = showPreview("C:/workspace", multi);
  await flush();

  assert.equal(tabs.length, 1);
  assert.match(tabs[0].label, /\(2 files\)$/);
  assert.equal(hasPendingPreview("C:/workspace"), true);

  closeTab();
  assert.equal(await decision, "cancel");
});

test(
  "a zero-file label is not proof that the diff was shown",
  { timeout: 10_000 },
  async () => {
    appVersion = "1.86.0";
    silentChanges = true;
    const decision = showPreview("C:/workspace", request());
    const outcome = decision.then(
      () => "resolved",
      (err: Error) => err.message,
    );
    await flush();

    // The 1.86 input is named before its resources are attached, so the tab can
    // read `(0 Dateien)` before any diff exists. It must not count as shown.
    tabs.push({ label: `${changesCalls[0].title} (0 Dateien)`, input: {} });
    await new Promise((resolve) => setTimeout(resolve, 700));

    assert.equal(hasPendingPreview("C:/workspace"), false);
    assert.match(await outcome, /could not be opened/);
  },
);

test("a localized multi-diff label still counts as shown", async () => {
  // 1.86 has no tab input, so the title is the only artifact. The suffix comes
  // from `localize`, so a German display language produces "(2 Dateien)".
  appVersion = "1.86.0";
  countLabel = (count) => `${count} Dateien`;
  const multi = request("a.txt", "A\n");
  multi.changes.push({
    absPath: "C:/workspace/b.txt",
    relPath: "b.txt",
    existed: true,
    original: "B\n",
    content: "B2\n",
    deleted: false,
  });

  const decision = showPreview("C:/workspace", multi);
  await flush();

  assert.match(tabs[0].label, /\(2 Dateien\)$/);
  assert.equal(hasPendingPreview("C:/workspace"), true);

  closeTab();
  assert.equal(await decision, "cancel");
});

test("the tab input proves the session even when the label does not", async () => {
  // 1.88 is the first host that reports `input.textDiffs`; the label is not
  // needed there, so even a name that does not start with the title is fine.
  appVersion = "1.90.0";
  silentChanges = true;
  const decision = showPreview("C:/workspace", request());
  await flush();

  const [, before, after] = changesCalls[0].entries[0];
  tabs.push({
    label: "ReptClip: preview",
    input: { textDiffs: [{ original: before, modified: after }] },
  });
  await new Promise((resolve) => setTimeout(resolve, 120));

  assert.equal(hasPendingPreview("C:/workspace"), true);
  closeTab();
  assert.equal(await decision, "cancel");
});

test(
  "a title without diff input is not proof on 1.88+",
  { timeout: 10_000 },
  async () => {
    appVersion = "1.90.0";
    silentChanges = true;
    const decision = showPreview("C:/workspace", request());
    const outcome = decision.then(
      () => "resolved",
      (err: Error) => err.message,
    );
    await flush();

    // On 1.88 the producer reports the input; the title alone (the bare
    // transient before resources attach) proves no diff was rendered.
    tabs.push({ label: changesCalls[0].title, input: {} });
    await new Promise((resolve) => setTimeout(resolve, 700));

    assert.equal(hasPendingPreview("C:/workspace"), false);
    assert.match(await outcome, /could not be opened/);
  },
);

test(
  "a tab showing another session's diff is not proof",
  { timeout: 10_000 },
  async () => {
    silentChanges = true;
    const decision = showPreview("C:/workspace", request());
    const outcome = decision.then(
      () => "resolved",
      (err: Error) => err.message,
    );
    await flush();

    const foreign = {
      scheme: "reptclip-preview",
      authority: "999999999",
      path: "/after/a.txt",
      toString: () => "reptclip-preview://999999999/after/a.txt",
    };
    tabs.push({
      label: changesCalls[0].title,
      input: { textDiffs: [{ original: foreign, modified: foreign }] },
    });
    await new Promise((resolve) => setTimeout(resolve, 700));

    assert.equal(hasPendingPreview("C:/workspace"), false);
    assert.match(await outcome, /could not be opened/);
  },
);

test("a two-digit count is not mistaken for a zero count", async () => {
  appVersion = "1.86.0";
  countLabel = (count) => `${count} Dateien`;
  const ten = request("f0.txt", "v0\n");
  for (let index = 1; index < 10; index += 1) {
    ten.changes.push({
      absPath: `C:/workspace/f${index}.txt`,
      relPath: `f${index}.txt`,
      existed: true,
      original: "old\n",
      content: `v${index}\n`,
      deleted: false,
    });
  }

  const decision = showPreview("C:/workspace", ten);
  await flush();

  assert.match(tabs[0].label, /\(10 Dateien\)$/);
  assert.equal(hasPendingPreview("C:/workspace"), true);
  closeTab();
  assert.equal(await decision, "cancel");
});

test("a new preview never reuses the previous session id", async () => {
  const first = showPreview("C:/workspace", request());
  await flush();
  const firstId = Number(afterUri(0).authority);
  closeTab();
  await first;

  const second = showPreview("C:/workspace", request());
  await flush();
  const secondId = Number(changesCalls[1].entries[0][2].authority);
  assert.ok(secondId > firstId, `${secondId} > ${firstId}`);
  closeTab();
  await second;
});

test("a bare title is not proof on 1.86", { timeout: 10_000 }, async () => {
  appVersion = "1.86.0";
  silentChanges = true;
  const decision = showPreview("C:/workspace", request());
  const outcome = decision.then(
    () => "resolved",
    (err: Error) => err.message,
  );
  await flush();

  // Echoing back the string we passed is not proof that a diff rendered.
  tabs.push({ label: changesCalls[0].title, input: {} });
  await new Promise((resolve) => setTimeout(resolve, 700));

  assert.equal(hasPendingPreview("C:/workspace"), false);
  assert.match(await outcome, /could not be opened/);
});

test("a deleted file's after side is empty", async () => {
  const deleting = request("a.txt", "gone\n");
  deleting.changes[0].deleted = true;

  const decision = showPreview("C:/workspace", deleting);
  await flush();

  const provider = providers.get("reptclip-preview")!;
  assert.equal(
    Buffer.from(provider.readFile(afterUri(0))).toString("utf8"),
    "",
  );
  assert.equal(
    Buffer.from(provider.readFile(changesCalls[0].entries[0][1])).toString(
      "utf8",
    ),
    "one\n",
  );

  closeTab();
  await decision;
});

test("a multi-file preview sends every change", async () => {
  const multi = request("a.txt", "A\n");
  multi.changes.push({
    absPath: "C:/workspace/b.txt",
    relPath: "b.txt",
    existed: true,
    original: "B\n",
    content: "B2\n",
    deleted: false,
  });

  const decision = showPreview("C:/workspace", multi);
  await flush();

  const provider = providers.get("reptclip-preview")!;
  assert.equal(changesCalls[0].entries.length, 2);
  assert.equal(
    Buffer.from(provider.readFile(changesCalls[0].entries[1][2])).toString(
      "utf8",
    ),
    "B2\n",
  );

  closeTab();
  await decision;
});

test("the preview tab is closed after the decision", async () => {
  const decision = showPreview("C:/workspace", request());
  await flush();
  assert.equal(tabs.length, 1);

  assert.equal(approvePendingPreview("C:/workspace"), true);
  assert.equal(await decision, "apply");

  // The product closes its own tab; this test did not remove it.
  assert.equal(tabs.length, 0);
});

test("two workspace folders keep independent preview state", async () => {
  const first = showPreview("C:/one", request("a.txt", "first proposal\n"));
  const second = showPreview("C:/two", request("b.txt", "second proposal\n"));
  await flush();

  const provider = providers.get("reptclip-preview")!;
  assert.equal(
    Buffer.from(provider.readFile(afterUri(0))).toString("utf8"),
    "first proposal\n",
  );

  closeTab(1);
  await flush();
  assert.equal(await second, "cancel");

  // The other folder's proposal is still readable and still undecided.
  assert.equal(
    Buffer.from(provider.readFile(afterUri(0))).toString("utf8"),
    "first proposal\n",
  );
  assert.equal(statusItems[0].disposed, false);

  assert.equal(approvePendingPreview("C:/one"), true);
  assert.equal(await first, "apply");
});

test("a second preview in the same folder cancels the first", async () => {
  const first = showPreview("C:/workspace", request());
  await flush();
  const second = showPreview("C:/workspace", request());
  await flush();

  assert.equal(await first, "cancel");
  warningAnswers.push("Cancel");
  await commands.get("reptclip.applyPendingPreview")!(
    "C:/workspace",
    Number(afterUri(1).authority),
  );
  assert.equal(await second, "cancel");
});

test("an Apply for preview A cannot approve superseding preview B", async () => {
  const first = showPreview("C:/workspace", request("a.txt", "first proposal\n"));
  await flush();
  const sessionA = Number(afterUri(0).authority);

  const second = showPreview("C:/workspace", request("b.txt", "second proposal\n"));
  await flush();
  const sessionB = Number(afterUri(1).authority);
  assert.notEqual(sessionB, sessionA);

  // A real A -> B swap, not a fabricated `(shown + 1)` session.
  assert.equal(approvePendingPreview("C:/workspace", sessionA), false);
  assert.equal(await first, "cancel");

  assert.equal(approvePendingPreview("C:/workspace", sessionB), true);
  assert.equal(await second, "apply");
});

test("a non-numeric session fails closed at the sink", async () => {
  const decision = showPreview("C:/workspace", request());
  await flush();
  assert.equal(approvePendingPreview("C:/workspace", NaN), false);

  const session = Number(afterUri(0).authority);
  assert.equal(approvePendingPreview("C:/workspace", session), true);
  assert.equal(await decision, "apply");
});

test("an unopenable diff refuses instead of applying blind", async () => {
  failCommands = true;

  await assert.rejects(
    () => showPreview("C:/workspace", request()),
    /The preview could not be opened, so nothing was applied/,
  );

  assert.equal(statusItems.length, 0);
});

test("a fallback that shows only the first file reports incomplete", async () => {
  failChanges = true;
  const decision = showPreview("C:/workspace", request());
  await flush();

  assert.equal(approvePendingPreview("C:/workspace"), true);

  assert.equal(await decision, "incomplete");
});

test("a multi-file fallback asks before applying unseen files", async () => {
  failChanges = true;
  const multi = request("a.txt", "A\n");
  multi.changes.push({
    absPath: "C:/workspace/b.txt",
    relPath: "b.txt",
    existed: true,
    original: "B\n",
    content: "B2\n",
    deleted: false,
  });

  const decision = showPreview("C:/workspace", multi);
  await flush();
  assert.equal(approvePendingPreview("C:/workspace"), true);

  // The warning is dismissed, so the unseen files are not written.
  assert.equal(await decision, "cancel");
  assert.match(warnings[0] ?? "", /b\.txt/);
  assert.doesNotMatch(warnings[0] ?? "", /a\.txt/);
});

test(
  "the unseen-files question expires instead of holding the lock",
  { timeout: 10_000 },
  async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    failChanges = true;
    hangWarnings = true;
    const multi = request("a.txt", "A\n");
    multi.changes.push({
      absPath: "C:/workspace/b.txt",
      relPath: "b.txt",
      existed: true,
      original: "B\n",
      content: "B2\n",
      deleted: false,
    });

    const decision = showPreview("C:/workspace", multi);
    await flush();
    assert.equal(approvePendingPreview("C:/workspace"), true);
    await flush();

    t.mock.timers.tick(INCOMPLETE_TIMEOUT_MS);
    await flush();

    assert.equal(await decision, "cancel");
  },
);

test("a missing tab API fails closed", async () => {
  tabGroupsAvailable = false;

  await assert.rejects(
    () => showPreview("C:/workspace", request()),
    /could not be opened/,
  );
});

test("accepting the unseen-files question returns incomplete", async () => {
  failChanges = true;
  const multi = request("a.txt", "A\n");
  multi.changes.push({
    absPath: "C:/workspace/b.txt",
    relPath: "b.txt",
    existed: true,
    original: "B\n",
    content: "B2\n",
    deleted: false,
  });
  warningAnswers.push("Apply all");

  const decision = showPreview("C:/workspace", multi);
  await flush();
  assert.equal(approvePendingPreview("C:/workspace"), true);

  assert.equal(await decision, "incomplete");
});

test("the unseen-files question reports the remainder past eight", async () => {
  failChanges = true;
  const multi = request("f0.txt", "v0\n");
  for (let index = 1; index < 10; index += 1) {
    multi.changes.push({
      absPath: `C:/workspace/f${index}.txt`,
      relPath: `f${index}.txt`,
      existed: true,
      original: "old\n",
      content: `v${index}\n`,
      deleted: false,
    });
  }

  const decision = showPreview("C:/workspace", multi);
  await flush();
  assert.equal(approvePendingPreview("C:/workspace"), true);

  assert.equal(await decision, "cancel");
  assert.match(warnings[0] ?? "", /f1\.txt/);
  assert.match(warnings[0] ?? "", /and 1 more/);
  assert.doesNotMatch(warnings[0] ?? "", /f0\.txt/);
});

test(
  "a tab registered a tick later still counts as shown",
  { timeout: 10_000 },
  async () => {
    appVersion = "1.86.0";
    silentChanges = true;
    const decision = showPreview("C:/workspace", request());
    await flush();

    tabs.push({ label: `${changesCalls[0].title} (1 files)`, input: {} });
    await new Promise((resolve) => setTimeout(resolve, 120));

    assert.equal(hasPendingPreview("C:/workspace"), true);
    closeTab();
    assert.equal(await decision, "cancel");
  },
);

test(
  "a diff command that never settles cannot hold the preview",
  { timeout: 10_000 },
  async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    hangCommands = true;
    const decision = showPreview("C:/workspace", request());
    await flush();
    const expectation = assert.rejects(decision, /could not be opened/);

    t.mock.timers.tick(OPEN_TIMEOUT_MS);
    await flush();

    await expectation;
  },
);

test("disposing the preview cancels a pending decision", async () => {
  const decision = showPreview("C:/workspace", request());
  await flush();

  disposePreview();

  assert.equal(await decision, "cancel");
});

test("an edited after document is captured into the plan on approval", async () => {
  const req = request("a.txt", "proposal\n");
  const decision = showPreview("C:/workspace", req);
  await flush();

  const after = afterUri(0);
  textDocuments.push({
    uri: after,
    getText: () => "edited by hand\n",
    isDirty: true,
    save: async () => true,
  });

  assert.equal(approvePendingPreview("C:/workspace"), true);
  assert.equal(await decision, "apply");

  // The same object `showPreview` was handed is the one `applyDiffs` commits,
  // so the plan itself must carry the edited text, not the diff's own text.
  assert.equal(req.changes[0].content, "edited by hand\n");
});

test("a dirty after document is saved before the preview tab closes", async () => {
  const req = request("a.txt", "proposal\n");
  const decision = showPreview("C:/workspace", req);
  await flush();

  const after = afterUri(0);
  let saved = false;
  textDocuments.push({
    uri: after,
    getText: () => "edited by hand\n",
    isDirty: true,
    save: async () => {
      saved = true;
      return true;
    },
  });

  assert.equal(approvePendingPreview("C:/workspace"), true);
  assert.equal(await decision, "apply");
  await flush();

  // Without this, closing a dirty virtual document would pop VS Code's own
  // "Save your changes?" prompt over the Apply/Cancel confirmation.
  assert.equal(
    saved,
    true,
    "the dirty document must be saved before the tab closes",
  );
});

test("editing a deleted file's after document has no effect", async () => {
  const deleting = request("a.txt", "gone\n");
  deleting.changes[0].deleted = true;
  const decision = showPreview("C:/workspace", deleting);
  await flush();

  const after = afterUri(0);
  textDocuments.push({
    uri: after,
    getText: () => "should be ignored\n",
    isDirty: true,
    save: async () => true,
  });

  assert.equal(approvePendingPreview("C:/workspace"), true);
  assert.equal(await decision, "apply");

  // A deletion's "after" side is intentionally blank; it is not something to
  // resurrect edits from.
  assert.equal(deleting.changes[0].content, "gone\n");
});

test("cancelling a preview discards edits but still saves the dirty document", async () => {
  const req = request("a.txt", "proposal\n");
  const decision = showPreview("C:/workspace", req);
  await flush();

  const after = afterUri(0);
  let saved = false;
  textDocuments.push({
    uri: after,
    getText: () => "edited by hand\n",
    isDirty: true,
    save: async () => {
      saved = true;
      return true;
    },
  });

  closeTab();
  assert.equal(await decision, "cancel");

  assert.equal(
    req.changes[0].content,
    "proposal\n",
    "a cancelled edit must not be committed",
  );
  assert.equal(
    saved,
    true,
    "the dirty document is still saved so closing the tab needs no prompt",
  );
});
