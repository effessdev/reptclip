// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import "../testing/registerMd";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import Module from "node:module";

/**
 * Transaction-boundary tests for the panel. They drive the real message
 * handler with a fake editor host, so "two Apply clicks" and "Apply then Undo"
 * are exercised as overlapping async handlers — the case where an edit used to
 * vanish while both operations reported success.
 */

const clipboardQueue: string[] = [];
const clipboardWrites: string[] = [];
let clipboardReadError: string | undefined;
let clipboardWriteError: string | undefined;
const events: string[] = [];
const posts: any[] = [];
/** Session of the preview the panel was last told about, for Apply messages. */
let previewSession: number | undefined;
let handler: ((message: any) => Promise<void>) | undefined;
const modalAnswers: (string | undefined)[] = [];
const configOverrides = new Map<string, unknown>();
const configInspections = new Map<string, unknown>();
let previewTabs: any[] = [];
let previewTabListeners: Array<() => void> = [];
let failChanges = false;
/** When true, the fake workspace refuses `applyEdit` (as VS Code can). */
let failApplyEdit = false;
/** When true, the fake document refuses to save (read-only disk). */
let failSave = false;

/** What `vscode.executeDocumentSymbolProvider` answers for the next call. */
let outlineSymbols: unknown[] | undefined;
let confirmDestructiveOperations = true;

const originalLoad = (Module as any)._load;
const fakeVscode: any = {
  version: "1.99.0",
  Uri: {
    file: (fsPath: string) => ({ fsPath, path: fsPath }),
    joinPath: (base: any, ...parts: string[]) => ({
      fsPath: path.join(base.fsPath, ...parts),
    }),
    from: (components: any) => ({
      ...components,
      fsPath: components.path,
      toString: () =>
        `${components.scheme}://${components.authority}${components.path}`,
    }),
  },
  RelativePattern: class {
    constructor(
      public base: any,
      public pattern: string,
    ) {}
  },
  Position: class {
    constructor(
      public line: number,
      public character: number,
    ) {}
  },
  Range: class {
    start: any;
    end: any;
    constructor(a: number, b: number, c: number, d: number) {
      this.start = { line: a, character: b };
      this.end = { line: c, character: d };
    }
  },
  WorkspaceEdit: class {
    operations: any[] = [];
    deleteFile(uri: any) {
      this.operations.push(["deleteFile", uri]);
    }
    createFile(uri: any) {
      this.operations.push(["createFile", uri]);
    }
    insert(uri: any, position: unknown, text: string) {
      this.operations.push(["insert", uri, position, text]);
    }
    replace(uri: any, range: unknown, text: string) {
      this.operations.push(["replace", uri, text]);
    }
  },
  workspace: {
    workspaceFolders: [] as any[],
    textDocuments: [] as any[],
    getWorkspaceFolder: (uri: any) => {
      const folders = fakeVscode.workspace.workspaceFolders ?? [];
      return folders.find((folder: any) => {
        const base = folder.uri.fsPath;
        const target = uri?.fsPath ?? "";
        return target === base || target.startsWith(base + path.sep);
      });
    },
    getConfiguration: () => ({
      get: (key: string, fallback: unknown) => {
        if (key === "confirmDestructiveOperations") {
          return confirmDestructiveOperations;
        }
        return configOverrides.has(key) ? configOverrides.get(key) : fallback;
      },
      inspect: (key: string) =>
        configInspections.get(key) ??
        (configOverrides.has(key)
          ? { globalValue: configOverrides.get(key) }
          : undefined),
    }),
    createFileSystemWatcher: () => ({
      onDidCreate: () => undefined,
      onDidChange: () => undefined,
      onDidDelete: () => undefined,
      dispose: () => undefined,
    }),
    onDidChangeConfiguration: () => ({ dispose: () => undefined }),
    onDidCloseTextDocument: () => ({ dispose: () => undefined }),
    onDidOpenTextDocument: () => ({ dispose: () => undefined }),
    registerTextDocumentContentProvider: () => ({ dispose: () => undefined }),
    registerFileSystemProvider: () => ({ dispose: () => undefined }),
    async applyEdit(edit: { operations: any[] }) {
      events.push("edit");
      if (failApplyEdit) {
        return false;
      }
      // A faithful host keeps the edit in the document buffer; the disk only
      // changes on save. With `failSave` the buffer must hold the new text.
      // A create is a file operation, so its empty file still appears on disk.
      if (failSave) {
        for (const operation of edit.operations) {
          const [kind, uri] = operation;
          if (kind === "createFile") {
            await fs.mkdir(path.dirname(uri.fsPath), { recursive: true });
            await fs.writeFile(uri.fsPath, "", "utf8");
          }
        }
        return true;
      }
      for (const operation of edit.operations) {
        const [kind, uri] = operation;
        const filePath = uri.fsPath;
        if (kind === "createFile") {
          await fs.mkdir(path.dirname(filePath), { recursive: true });
          await fs.writeFile(filePath, "", "utf8");
          continue;
        }
        if (kind === "deleteFile") {
          await fs.rm(filePath, { force: true });
          continue;
        }
        if (kind === "insert") {
          const existing = await fs.readFile(filePath, "utf8").catch(() => "");
          await fs.writeFile(filePath, existing + operation[3], "utf8");
          continue;
        }
        if (kind === "replace") {
          await fs.writeFile(filePath, operation[2], "utf8");
        }
      }
      return true;
    },
    async openTextDocument(uri: { fsPath: string }) {
      const content = await fs.readFile(uri.fsPath, "utf8").catch(() => "");
      return {
        uri,
        lineCount: content.split(/\r?\n/).length,
        getText: () => content,
        version: 1,
        save: async () => !failSave,
      };
    },
  },
  commands: {
    async executeCommand(command: string, ...args: unknown[]) {
      if (command === "vscode.executeDocumentSymbolProvider") {
        return outlineSymbols;
      }
      if (command === "vscode.changes" || command === "vscode.diff") {
        if (failChanges && command === "vscode.changes") {
          throw new Error("command not found: vscode.changes");
        }
        events.push(command);
        if (command === "vscode.diff") {
          previewTabs.push({
            label: args[2] as string,
            input: { original: args[0], modified: args[1] },
          });
        } else {
          const entries = args[1] as Array<[unknown, any, any]>;
          previewTabs.push({
            label: `${args[0]} (${entries.length} files)`,
            // 1.99 reports the before/after URIs on the tab itself.
            input: {
              textDiffs: entries.map(([, before, after]) => ({
                original: before,
                modified: after,
              })),
            },
          });
        }
        return undefined;
      }
      return undefined;
    },
    registerCommand: () => ({ dispose: () => undefined }),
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
  window: {
    activeTextEditor: undefined,
    get tabGroups() {
      return {
        get all() {
          return [{ tabs: previewTabs }];
        },
        onDidChangeTabs(listener: () => void) {
          previewTabListeners.push(listener);
          return { dispose: () => undefined };
        },
        close(tabsToClose: any[]) {
          const closing = new Set(tabsToClose);
          previewTabs = previewTabs.filter((tab) => !closing.has(tab));
          previewTabListeners.forEach((listener) => listener());
          return Promise.resolve(true);
        },
      };
    },
    async showTextDocument() {
      events.push("show");
      return undefined;
    },
    createStatusBarItem: () => ({
      text: "",
      tooltip: "",
      command: "",
      show: () => undefined,
      hide: () => undefined,
      dispose: () => undefined,
    }),
    async showWarningMessage(message: string) {
      posts.push({ type: "warning", message });
      // Every modal is dismissed unless a test queued an answer.
      return modalAnswers.shift();
    },
    async showInformationMessage() {
      // The preview is decided in the panel or from the status bar; the host
      // only sends this for a late status-bar answer.
      return undefined;
    },
  },
  env: {
    clipboard: {
      async readText() {
        events.push("clipboard");
        if (clipboardReadError !== undefined) {
          const message = clipboardReadError;
          clipboardReadError = undefined;
          throw new Error(message);
        }
        return clipboardQueue.shift() ?? "";
      },
      async writeText(text: string) {
        if (clipboardWriteError !== undefined) {
          throw new Error(clipboardWriteError);
        }
        clipboardWrites.push(text);
        return undefined;
      },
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

const { ReptclipViewProvider, initMessage } =
  require("./ReptClipViewProvider") as typeof import("./ReptClipViewProvider");
const { createWriteCounter } = require("./ReptClipViewProvider") as {
  createWriteCounter: () => {
    enter(): void;
    leave(): void;
    busy(): boolean;
  };
};
const lastExecution =
  require("./ReptClipViewProvider/lastExecution") as typeof import("./ReptClipViewProvider/lastExecution");
const { projectKey } = require("./projectKey") as typeof import("./projectKey");
const { captureBuffers } =
  require("./ReptClipViewProvider/buffers") as typeof import("./ReptClipViewProvider/buffers");

const block = (file: string, search: string, replace: string) =>
  [file, "<<<<<<< SEARCH", search, "=======", replace, ">>>>>>> REPLACE"].join(
    "\n",
  );

const state = { pattern: "*.ts", gitignore: true, diffFormat: true };

/** Clipboard content for the Execute button: a write block with its header. */
const writeBlock = (file: string, search: string, replace: string) =>
  `block-type: write\n${block(file, search, replace)}`;

/** One click on the Execute button. */
const execute = () => handler!({ type: "execute", state });

const { hasPendingPreview } =
  require("./ReptClipViewProvider/preview") as typeof import("./ReptClipViewProvider/preview");

/** Waits until the preview is registered, i.e. the diff and the Apply button. */
async function waitForPreview(root: string): Promise<void> {
  for (let i = 0; i < 100 && !hasPendingPreview(root); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(hasPendingPreview(root), true, "the preview opened");
}

/** Closing the preview tab is the panel's cancel path. */
async function closePreviewTabs(): Promise<void> {
  await fakeVscode.window.tabGroups.close([
    ...fakeVscode.window.tabGroups.all[0].tabs,
  ]);
  await new Promise((resolve) => setImmediate(resolve));
}

/** One click on Execute; the fake config mock always falls back to copyToClipboard's default (true) and outputFile's default (""), matching a read block's needs. */
const executeRead = () => handler!({ type: "execute", state });

function mount(rootDir: string): void {
  clipboardQueue.length = 0;
  clipboardWrites.length = 0;
  clipboardReadError = undefined;
  clipboardWriteError = undefined;
  events.length = 0;
  posts.length = 0;
  previewSession = undefined;
  modalAnswers.length = 0;
  configOverrides.clear();
  configInspections.clear();
  // State storage has its own tests; it would add a .gitignore edit to every
  // write block here.
  configOverrides.set("storeProjectState", false);
  // These tests pin the confirmation paths; preview has its own tests below.
  configOverrides.set("previewBeforeApply", "never");
  previewTabs = [];
  failChanges = false;
  failApplyEdit = false;
  failSave = false;
  handler = undefined;
  outlineSymbols = undefined;
  confirmDestructiveOperations = true;
  fakeVscode.workspace.workspaceFolders = [{ uri: { fsPath: rootDir } }];

  const provider = new ReptclipViewProvider({
    fsPath: path.join(rootDir, "extension"),
  } as any);
  const view = {
    webview: {
      options: {},
      html: "",
      cspSource: "vscode-resource:",
      asWebviewUri: (uri: any) => uri,
      postMessage: async (message: any) => {
        if (message.type === "previewState") {
          previewSession =
            message.pending && typeof message.session === "number"
              ? message.session
              : undefined;
        }
        posts.push(message);
        return true;
      },
      onDidReceiveMessage: (fn: any) => {
        handler = fn;
        return { dispose: () => undefined };
      },
    },
    onDidDispose: () => ({ dispose: () => undefined }),
  };
  provider.resolveWebviewView(view as any);
}

async function makeRoot(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

test("an Apply queued behind another reads the file after the first write", async () => {
  const root = await makeRoot("reptclip-scope-apply-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "one\ntwo\n", "utf8");

  mount(root);
  // The second click carries a diff that was valid a moment ago; once the
  // first click rewrote that line it must not match the stale copy.
  clipboardQueue.push(
    writeBlock("a.txt", "one", "ONE"),
    writeBlock("a.txt", "one", "ONE AGAIN"),
  );

  await Promise.all([execute(), execute()]);

  assert.equal(await fs.readFile(file, "utf8"), "ONE\ntwo\n");
  const results = posts.filter((post) => post.type === "executeResult");
  assert.equal(results.length, 2);
  assert.equal(
    results.filter((post) => !post.isError).length,
    1,
    JSON.stringify(results),
  );
  const rejected = results.find((post) => post.isError);
  assert.match(
    rejected.status,
    /^Error copied to clipboard\. Not applied\. No files were changed\./,
  );
  // The status shows the full reason too; it is also copied to the clipboard.
  const failureText = clipboardWrites.find((text) =>
    text.startsWith("Not applied."),
  );
  assert.match(failureText ?? "", /no match/i);
});

test("an Undo after an Execute sees that Execute's checkpoint", async () => {
  const root = await makeRoot("reptclip-scope-undo-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "one\n", "utf8");

  mount(root);
  clipboardQueue.push(writeBlock("a.txt", "one", "ONE"));

  // Execute no longer takes the lock in the click's own tick (it has to read
  // the clipboard and its header first), so an Undo fired alongside it could
  // win the lock and find nothing. Undo after Execute has finished instead.
  await execute();
  await handler!({ type: "undo" });

  assert.equal(await fs.readFile(file, "utf8"), "one\n");
  const undo = posts.find((post) => post.type === "undoResult");
  assert.ok(undo, "undo result missing");
  assert.equal(undo.ok, true, JSON.stringify(undo));
});

const uiState = {
  attach: "src/**",
  exclude: "dist/**",
  projectStructure: false,
  diffFormat: true,
  files: true,
};

/**
 * Makes `.reptclip/last-applied.json` unwritable by putting a folder where the
 * file belongs, so saving or clearing the fingerprint fails like a read-only
 * disk would.
 */
async function breakFingerprintStore(root: string): Promise<void> {
  const file = path.join(root, ".reptclip", "last-applied.json");
  await fs.mkdir(path.join(root, ".reptclip"), { recursive: true });
  await fs.rm(file, { force: true });
  await fs.mkdir(file);
}

test("panel state stays pending until project storage is initialized", async () => {
  const root = await makeRoot("Reptclip-State-");
  await fs.writeFile(path.join(root, "a.txt"), "one\n", "utf8");
  mount(root);
  configOverrides.set("storeProjectState", true);

  await handler!({ type: "stateChanged", state: uiState });
  await assert.rejects(fs.stat(path.join(root, ".reptclip")));

  clipboardQueue.push(writeBlock("a.txt", "one", "two"));
  await handler!({ type: "execute", state: uiState });

  assert.equal(await fs.readFile(path.join(root, "a.txt"), "utf8"), "two\n");
  await assert.rejects(fs.stat(path.join(root, ".reptclip")));
  await assert.rejects(fs.stat(path.join(root, ".gitignore")));

  const result = posts.filter((post) => post.type === "executeResult").at(-1);
  assert.equal(result?.isError, false, JSON.stringify(result));
  assert.match(result.status, /Applied: 1 modified, 0 created, 0 deleted/);

  // UI changes remain pending until the explicit initialization flow prepares
  // the state folder.
  await handler!({
    type: "stateChanged",
    state: { ...uiState, attach: "lib/**" },
  });
  await assert.rejects(fs.stat(path.join(root, ".reptclip")));
});

test("turning storeProjectState off writes nothing", async () => {
  const root = await makeRoot("reptclip-state-off-");
  await fs.writeFile(path.join(root, "a.txt"), "one\n", "utf8");
  mount(root);
  configOverrides.set("storeProjectState", false);

  clipboardQueue.push(writeBlock("a.txt", "one", "two"));
  await handler!({ type: "execute", state: uiState });

  assert.equal(await fs.readFile(path.join(root, "a.txt"), "utf8"), "two\n");
  await assert.rejects(fs.stat(path.join(root, ".reptclip")));
  await assert.rejects(fs.stat(path.join(root, ".gitignore")));
});

test("a write block leaves an existing .reptclip ignore entry alone", async () => {
  const root = await makeRoot("reptclip-state-ignored-");
  await fs.writeFile(path.join(root, "a.txt"), "one\n", "utf8");
  const originalGitignore = "node_modules/\n.reptclip/\n";
  await fs.writeFile(path.join(root, ".gitignore"), originalGitignore, "utf8");
  mount(root);
  configOverrides.set("storeProjectState", true);

  clipboardQueue.push(writeBlock("a.txt", "one", "two"));
  await handler!({ type: "execute", state: uiState });

  assert.equal(
    await fs.readFile(path.join(root, ".gitignore"), "utf8"),
    originalGitignore,
  );
  await assert.rejects(fs.stat(path.join(root, ".reptclip")));
});

test("a write block does not append a state-folder entry to .gitignore", async () => {
  const root = await makeRoot("reptclip-state-append-");
  await fs.writeFile(path.join(root, "a.txt"), "one\n", "utf8");
  const originalGitignore = "node_modules/";
  await fs.writeFile(path.join(root, ".gitignore"), originalGitignore, "utf8");
  mount(root);
  configOverrides.set("storeProjectState", true);

  clipboardQueue.push(writeBlock("a.txt", "one", "two"));
  await handler!({ type: "execute", state: uiState });

  assert.equal(
    await fs.readFile(path.join(root, ".gitignore"), "utf8"),
    originalGitignore,
  );
  await assert.rejects(fs.stat(path.join(root, ".reptclip")));
  const result = posts.filter((post) => post.type === "executeResult").at(-1);
  assert.equal(result?.isError, false, JSON.stringify(result));
  assert.match(result.status, /Applied: 1 modified, 0 created, 0 deleted/);
});

test("an apply through a linked workspace still matches the dirty buffer", async (t) => {
  const real = await makeRoot("reptclip-link-real-");
  const holder = await makeRoot("reptclip-link-holder-");
  const link = path.join(holder, "project");
  try {
    await fs.symlink(
      real,
      link,
      process.platform === "win32" ? "junction" : "dir",
    );
  } catch {
    t.skip("this environment cannot create a directory link");
    return;
  }
  t.after(async () => {
    await fs.rmdir(link).catch(() => undefined);
    await fs
      .rm(holder, { recursive: true, force: true })
      .catch(() => undefined);
    await fs.rm(real, { recursive: true, force: true }).catch(() => undefined);
  });

  await fs.writeFile(path.join(real, "a.txt"), "one\ntwo\n", "utf8");
  mount(link);

  // The user has the file open through the link, with an unsaved line that is
  // not on disk. The diff only matches that unsaved text.
  const bufferPath = path.join(link, "a.txt");
  fakeVscode.workspace.textDocuments = [
    {
      uri: {
        scheme: "file",
        fsPath: bufferPath,
        toString: () => `file://${bufferPath.replace(/\\/g, "/")}`,
      },
      isDirty: true,
      version: 2,
      getText: () => "two\n",
    },
  ];

  clipboardQueue.push(writeBlock("a.txt", "two", "TWO"));
  await execute();

  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, false, JSON.stringify(result));
  assert.equal(await fs.readFile(path.join(real, "a.txt"), "utf8"), "TWO\n");
  fakeVscode.workspace.textDocuments = [];
});

test("a write block is previewed by default", async () => {
  const root = await makeRoot("reptclip-preview-default-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "default-one\n", "utf8");

  mount(root);
  // mount() pins the confirmation paths to "never"; this test wants the
  // shipped default, so the override is removed.
  configOverrides.delete("previewBeforeApply");
  clipboardQueue.push(writeBlock("a.txt", "default-one", "default-two"));
  const running = execute();
  await waitForPreview(root);
  // Closing the preview is the panel's cancel path.
  await closePreviewTabs();
  await running;

  const result = posts.find((post) => post.type === "executeResult");
  assert.match(result?.status ?? "", /^Cancelled: /);
  assert.equal(await fs.readFile(file, "utf8"), "default-one\n");
});

test("the ready handshake sends init with the preview state", async () => {
  const root = await makeRoot("reptclip-ready-init-");
  await fs.writeFile(path.join(root, "a.txt"), "ready-one\n", "utf8");

  mount(root);
  posts.length = 0;
  await handler!({ type: "ready" });
  const first = posts.find((post) => post.type === "init");
  assert.ok(first, `ready must produce init: ${JSON.stringify(posts)}`);
  assert.equal(first.previewPending, false, "nothing waits yet");

  // Open a preview, then ask for init as a freshly attached webview would.
  configOverrides.set("previewBeforeApply", "always");
  clipboardQueue.push(writeBlock("a.txt", "ready-one", "ready-two"));
  const running = execute();
  await waitForPreview(root);

  posts.length = 0;
  await handler!({ type: "ready" });
  const second = posts.find((post) => post.type === "init");
  assert.equal(
    second?.previewPending,
    true,
    "a panel that attaches mid-preview starts in Apply",
  );
  assert.equal(
    typeof second?.previewSession,
    "number",
    "attaching mid-preview also learns the preview identity",
  );

  await handler!({ type: "applyPreview", session: previewSession ?? 0 });
  await running;
});

test("the busy state survives the first of two writes", () => {
  const counter = createWriteCounter();
  counter.enter();
  counter.enter();
  assert.equal(counter.busy(), true);

  counter.leave();
  assert.equal(counter.busy(), true, "the second write still holds the state");

  counter.leave();
  assert.equal(counter.busy(), false);
});

test("a read block never reports a write in progress", async () => {
  const root = await makeRoot("reptclip-read-branch-");
  await fs.writeFile(path.join(root, "a.txt"), "read-branch\n", "utf8");

  const { handleExecute } =
    require("./ReptClipViewProvider/execute") as typeof import("./ReptClipViewProvider/execute");
  const calls: boolean[] = [];
  clipboardQueue.push("block-type: read\ncat a.txt\n");
  await handleExecute(
    { type: "execute", state } as any,
    root,
    () => undefined,
    {} as any,
    (active) => calls.push(active),
  );

  assert.deepEqual(calls, [], "the read branch must not enter the write state");
});

test("a read block does not claim an apply", async () => {
  const root = await makeRoot("reptclip-read-not-apply-");
  await fs.writeFile(path.join(root, "a.txt"), "read-one\n", "utf8");

  mount(root);
  let release: (() => void) | undefined;
  const originalRead = fakeVscode.env.clipboard.readText;
  fakeVscode.env.clipboard.readText = () =>
    new Promise<string>((resolve) => {
      release = () => resolve("block-type: read\ncat a.txt\n");
    });

  try {
    const running = execute();
    for (let i = 0; i < 60 && release === undefined; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.ok(release, "the read started");

    posts.length = 0;
    await handler!({ type: "undo" });
    const refusal = posts.find(
      (post) =>
        post.type === "executeResult" &&
        /apply is in progress/i.test(post.status),
    );
    assert.equal(refusal, undefined, "a read is not an apply");

    release!();
    await running;
  } finally {
    fakeVscode.env.clipboard.readText = originalRead;
  }
});

test("the shipped default previews every block", () => {
  const pkg = JSON.parse(readFileSync(path.resolve("package.json"), "utf8"));
  const setting =
    pkg.contributes.configuration.properties["reptclip.previewBeforeApply"];
  assert.equal(setting.default, "always", "the manifest is what users get");
});

test("Apply without a pending preview resynchronises the panel", async () => {
  const root = await makeRoot("reptclip-preview-none-");
  mount(root);

  posts.length = 0;
  await handler!({ type: "applyPreview", session: previewSession ?? 0 });

  const sync = posts.find(
    (post) => post.type === "previewState" && post.pending === false,
  );
  assert.ok(sync, "the panel is told there is nothing to apply");
  const result = posts.find((post) => post.type === "executeResult");
  assert.match(result?.status ?? "", /no preview to apply/i);
});

test("cancelling a preview does not overwrite the clipboard", async () => {
  const root = await makeRoot("reptclip-preview-cancel-");
  await fs.writeFile(path.join(root, "a.txt"), "cancel-one\n", "utf8");

  mount(root);
  configOverrides.delete("previewBeforeApply");
  clipboardQueue.push(writeBlock("a.txt", "cancel-one", "cancel-two"));
  const running = execute();
  await waitForPreview(root);
  await closePreviewTabs();
  await running;

  const result = posts.find((post) => post.type === "executeResult");
  assert.match(result?.status ?? "", /^Cancelled: /);
  assert.equal(clipboardWrites.length, 0, "a cancel is not an error to paste");
  assert.equal(
    await fs.readFile(path.join(root, "a.txt"), "utf8"),
    "cancel-one\n",
  );
});

test("an unrelated open document does not cancel the apply", async () => {
  const document = (fsPath: string) => ({
    uri: {
      scheme: "file",
      fsPath,
      toString: () => `file://${fsPath}`,
    },
    isDirty: false,
    isClosed: false,
    version: 1,
    getText: () => "",
  });
  const target = document("C:/workspace/a.txt");
  const other = document("C:/workspace/notes.txt");
  fakeVscode.workspace.textDocuments = [target, other];
  try {
    const captured = captureBuffers();
    // The user edits another file while the preview is open: the apply is still
    // about a.txt, so it must not be blamed for it.
    other.version = 2;
    await assert.doesNotReject(() =>
      captured.assertCurrent(["C:/workspace/a.txt"]),
    );

    target.version = 2;
    await assert.rejects(
      () => captured.assertCurrent(["C:/workspace/a.txt"]),
      /A file changed while the diff was being prepared/,
    );
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
});

test("a preview for the panel's folder reaches it although another folder is active", async () => {
  const rootA = await makeRoot("reptclip-multi-a-");
  const rootB = await makeRoot("reptclip-multi-b-");
  await fs.writeFile(path.join(rootA, "a.txt"), "multi-one\n", "utf8");
  await fs.writeFile(path.join(rootB, "b.txt"), "other\n", "utf8");

  mount(rootA);
  configOverrides.set("previewBeforeApply", "always");
  fakeVscode.workspace.workspaceFolders = [
    { uri: { fsPath: rootA } },
    { uri: { fsPath: rootB } },
  ];
  // The user focuses a file from the other folder while the preview is open.
  fakeVscode.window.activeTextEditor = {
    document: {
      uri: {
        scheme: "file",
        fsPath: path.join(rootB, "b.txt"),
        toString: () => "file:///multi-b/b.txt",
      },
    },
  };

  try {
    clipboardQueue.push(writeBlock("a.txt", "multi-one", "multi-two"));
    const running = execute();
    await waitForPreview(rootA);
    const pending = posts.find(
      (post) => post.type === "previewState" && post.pending === true,
    );
    assert.ok(pending, `the panel is told Apply: ${JSON.stringify(posts)}`);

    await handler!({ type: "applyPreview", session: previewSession ?? 0 });
    await running;
    assert.equal(
      await fs.readFile(path.join(rootA, "a.txt"), "utf8"),
      "multi-two\n",
    );
  } finally {
    fakeVscode.window.activeTextEditor = undefined;
  }
});

test("actions are refused while the diff tab is still opening", async () => {
  const root = await makeRoot("reptclip-preview-opening-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "opening-one\n", "utf8");

  mount(root);
  configOverrides.set("previewBeforeApply", "always");

  // Hold the diff command: the preview exists but has no registered decision.
  const originalCommand = fakeVscode.commands.executeCommand;
  let release: (() => void) | undefined;
  fakeVscode.commands.executeCommand = (command: string, ...args: any[]) =>
    command === "vscode.changes"
      ? new Promise((resolve) => {
          release = () => {
            originalCommand(command, ...args).then(resolve, resolve);
          };
        })
      : originalCommand(command, ...args);

  try {
    clipboardQueue.push(writeBlock("a.txt", "opening-one", "opening-two"));
    const running = execute();
    // Wait until the diff command is actually held, not just until the click
    // was queued: the clipboard read and the plan come first.
    for (let i = 0; i < 60 && release === undefined; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.ok(release, "the diff command was held");

    posts.length = 0;
    await handler!({ type: "undo" });
    const refused = posts.find((post) => post.type === "executeResult");
    assert.equal(refused?.isError, true, JSON.stringify(refused));
    assert.match(refused?.status ?? "", /apply is in progress/i);

    release!();
    await waitForPreview(root);
    await handler!({ type: "applyPreview", session: previewSession ?? 0 });
    await running;
    assert.equal(await fs.readFile(file, "utf8"), "opening-two\n");
  } finally {
    fakeVscode.commands.executeCommand = originalCommand;
  }
});

test("applying does not open the affected files", async () => {
  const root = await makeRoot("reptclip-no-reveal-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "reveal-one\n", "utf8");

  mount(root);
  configOverrides.set("previewBeforeApply", "never");
  clipboardQueue.push(writeBlock("a.txt", "reveal-one", "reveal-two"));
  const before = events.filter((event) => event === "show").length;
  await execute();

  assert.equal(
    events.filter((event) => event === "show").length,
    before,
    "the preview replaced the reveal",
  );
  assert.equal(await fs.readFile(file, "utf8"), "reveal-two\n");
});

test("other panel actions are refused while a preview waits", async () => {
  const root = await makeRoot("reptclip-preview-guard-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "guard-one\n", "utf8");

  mount(root);
  configOverrides.set("previewBeforeApply", "always");
  clipboardQueue.push(writeBlock("a.txt", "guard-one", "guard-two"));
  const running = execute();
  await waitForPreview(root);

  posts.length = 0;
  for (const message of [
    { type: "undo" },
    { type: "redo" },
    { type: "run", state },
    { type: "execute", state },
  ] as any[]) {
    await handler!(message);
    const refused = posts
      .filter((post) => post.type === "executeResult")
      .at(-1);
    assert.equal(
      refused?.isError,
      true,
      `${message.type}: ${JSON.stringify(refused)}`,
    );
    assert.match(refused?.status ?? "", /A preview is open/);
  }
  assert.equal(events.includes("edit"), false, "no write ran");
  assert.equal(
    posts.some((post) => post.type === "runResult"),
    false,
    "context generation did not run",
  );

  posts.length = 0;
  await handler!({ type: "applyPreview", session: previewSession ?? 0 });
  await running;
  assert.equal(await fs.readFile(file, "utf8"), "guard-two\n");
});

test("closing a dirty buffer during the preview refuses the write", async () => {
  const root = await makeRoot("reptclip-preview-closed-buffer-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "disk\n", "utf8");

  mount(root);
  configOverrides.set("previewBeforeApply", "always");
  const document = {
    uri: {
      scheme: "file",
      fsPath: file,
      toString: () => `file://${file.replace(/\\/g, "/")}`,
    },
    isDirty: true,
    isClosed: false,
    version: 1,
    getText: () => "buffer\n",
  };
  fakeVscode.workspace.textDocuments = [document];

  try {
    clipboardQueue.push(writeBlock("a.txt", "buffer", "changed"));
    const running = execute();
    await waitForPreview(root);
    // The user discards the dirty editor while the diff is open.
    document.isClosed = true;
    fakeVscode.workspace.textDocuments = [];
    await handler!({ type: "applyPreview", session: previewSession ?? 0 });
    await running;

    const result = posts.find((post) => post.type === "executeResult");
    assert.equal(result?.isError, true, JSON.stringify(result));
    assert.match(result.status, /closed while the diff was being prepared/);
    assert.equal(await fs.readFile(file, "utf8"), "disk\n");
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
});

test("a closed dirty file is matched by identity, not by spelling", async () => {
  const document = {
    uri: {
      scheme: "file",
      fsPath: "C:/workspace/a.txt",
      toString: () => "file:///C:/workspace/a.txt",
    },
    isDirty: true,
    isClosed: true,
    version: 1,
    getText: () => "buffer\n",
  };
  fakeVscode.workspace.textDocuments = [document];
  try {
    // Identity says these are different files, whatever the spelling.
    const captured = captureBuffers(async (first, second) => first === second);
    await assert.doesNotReject(() =>
      captured.assertCurrent(["C:/WORKSPACE/A.TXT"]),
    );
    await assert.rejects(
      () => captured.assertCurrent(["C:/workspace/a.txt"]),
      /closed while the diff was being prepared/,
    );
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
});

test("an identity match aborts even when the spelling differs", async () => {
  const document = {
    uri: {
      scheme: "file",
      fsPath: "C:/workspace/a.txt",
      toString: () => "file:///C:/workspace/a.txt",
    },
    isDirty: true,
    isClosed: true,
    version: 1,
    getText: () => "buffer\n",
  };
  fakeVscode.workspace.textDocuments = [document];
  try {
    // The filesystem says these are the same file; the plan's spelling is not
    // the document's, so only the identity fallback can catch the closed one.
    const captured = captureBuffers(async () => true);
    await assert.rejects(
      () => captured.assertCurrent(["C:/WORKSPACE/A.TXT"]),
      /closed while the diff was being prepared/,
    );
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
});

test("a case-only neighbour is a different file on a case-sensitive disk", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-buffer-case-"));
  t.after(async () => {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  });
  const lower = path.join(dir, "a.txt");
  const upper = path.join(dir, "A.txt");
  await fs.writeFile(lower, "lower\n", "utf8");
  await fs.writeFile(upper, "upper\n", "utf8");
  const [a, b] = await Promise.all([
    fs.stat(lower, { bigint: true }),
    fs.stat(upper, { bigint: true }),
  ]);
  if (a.ino === 0n || (a.dev === b.dev && a.ino === b.ino)) {
    t.skip("case-insensitive filesystem: the two names are one file");
    return;
  }

  const document = {
    uri: {
      scheme: "file",
      fsPath: lower,
      toString: () => `file://${lower.replace(/\\/g, "/")}`,
    },
    isDirty: true,
    isClosed: true,
    version: 1,
    getText: () => "lower\n",
  };
  fakeVscode.workspace.textDocuments = [document];
  try {
    const captured = captureBuffers();
    // The target is the other file: spelling alone must not connect them.
    await assert.doesNotReject(() => captured.assertCurrent([upper]));
    await assert.rejects(
      () => captured.assertCurrent([lower]),
      /closed while the diff was being prepared/,
    );
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
});

test("both clicks read the clipboard before the first edit", async () => {
  const root = await makeRoot("reptclip-clip-order-");
  await fs.writeFile(path.join(root, "a.txt"), "one\n", "utf8");

  mount(root);
  // The second diff does not match anything; it only has to get its own
  // clipboard entry while the first click is still queued, not after it wrote.
  clipboardQueue.push(
    writeBlock("a.txt", "one", "ONE"),
    writeBlock("a.txt", "missing", "x"),
  );

  await Promise.all([execute(), execute()]);

  assert.deepEqual(
    events.slice(0, 2),
    ["clipboard", "clipboard"],
    events.join(" | "),
  );
});

test("a write block that fails to apply copies the error to the clipboard", async () => {
  const root = await makeRoot("reptclip-fail-write-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "one\n", "utf8");

  mount(root);
  clipboardQueue.push(writeBlock("a.txt", "missing", "x"));

  await execute();

  assert.equal(await fs.readFile(file, "utf8"), "one\n");
  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, true, JSON.stringify(result));
  assert.match(
    result.status,
    /^Error copied to clipboard\. Not applied\. No files were changed\. [\s\S]*no match/i,
  );
  assert.equal(clipboardWrites.length, 1, clipboardWrites.join(" | "));
  assert.match(
    clipboardWrites[0],
    /^Not applied\. No files were changed\. [\s\S]*no match/i,
  );
});

test("an empty write block copies the error to the clipboard", async () => {
  const root = await makeRoot("reptclip-fail-empty-");

  mount(root);
  clipboardQueue.push("block-type: write\n");

  await execute();

  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, true, JSON.stringify(result));
  assert.deepEqual(clipboardWrites, [
    "Not applied. No files were changed. The block has no changes. Add file operations below the header (Search/Replace, create, move, delete).",
  ]);
});

test("an empty read block copies the error to the clipboard", async () => {
  const root = await makeRoot("reptclip-fail-read-");

  mount(root);
  clipboardQueue.push("block-type: read\n");

  await execute();

  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, true, JSON.stringify(result));
  assert.equal(
    result.status,
    "Error copied to clipboard. The block has no commands. Add cat/outline/grep/read-lines lines below the header.",
  );
  // Read failures copy the bare message, without the "Not applied." prefix
  // that write failures use.
  assert.deepEqual(clipboardWrites, [
    "The block has no commands. Add cat/outline/grep/read-lines lines below the header.",
  ]);
});

test("a clipboard without a block-type header copies the error to the clipboard", async () => {
  const root = await makeRoot("reptclip-fail-header-");

  mount(root);
  clipboardQueue.push("cat a.txt\n");

  await execute();

  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, true, JSON.stringify(result));
  assert.equal(
    result.status,
    'Error copied to clipboard. Clipboard must start with "block-type: read" or "block-type: write".',
  );
  assert.deepEqual(clipboardWrites, [
    'Clipboard must start with "block-type: read" or "block-type: write".',
  ]);
});

test("two blocks pasted together are refused before anything runs", async () => {
  const root = await makeRoot("reptclip-fail-two-blocks-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "one\n", "utf8");

  mount(root);
  clipboardQueue.push(
    `${writeBlock("a.txt", "one", "two")}\nblock-type: read\ncat a.txt\n`,
  );

  await execute();

  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, true, JSON.stringify(result));
  assert.equal(
    result.status,
    "Error copied to clipboard. Clipboard contains more than one block. Paste one block-type block at a time.",
  );
  assert.equal(await fs.readFile(file, "utf8"), "one\n");
  assert.deepEqual(clipboardWrites, [
    "Clipboard contains more than one block. Paste one block-type block at a time.",
  ]);
});

test("a write block that deletes asks first and changes nothing when dismissed", async () => {
  const root = await makeRoot("reptclip-destructive-no-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "keep\n", "utf8");

  mount(root);
  clipboardQueue.push("block-type: write\na.txt\ndelete\n");
  await execute();

  const warning = posts.find((post) => post.type === "warning");
  assert.match(
    warning?.message ?? "",
    /deletes or moves 1 file\(s\)[\s\S]*delete a\.txt/,
  );
  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, true, JSON.stringify(result));
  assert.match(
    result.status,
    /Cancelled: delete a\.txt\. Nothing was applied\./,
  );
  assert.equal(await fs.readFile(file, "utf8"), "keep\n");
});

test("a write block that deletes applies after the confirmation", async () => {
  const root = await makeRoot("reptclip-destructive-yes-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "bye\n", "utf8");

  mount(root);
  const original = fakeVscode.window.showWarningMessage;
  fakeVscode.window.showWarningMessage = async () => "Apply changes";
  try {
    clipboardQueue.push("block-type: write\na.txt\ndelete\n");
    await execute();
  } finally {
    fakeVscode.window.showWarningMessage = original;
  }

  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, false, JSON.stringify(result));
  assert.equal(
    await fs.access(file).then(
      () => true,
      () => false,
    ),
    false,
  );
  assert.match(
    clipboardWrites[0],
    /^Applied: 0 modified, 0 created, 1 deleted\./,
  );
});

test("the destructive confirmation setting can silence delete warnings", async () => {
  const root = await makeRoot("reptclip-destructive-silent-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "bye\n", "utf8");

  mount(root);
  confirmDestructiveOperations = false;
  clipboardQueue.push("block-type: write\na.txt\ndelete\n");
  await execute();

  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, false, JSON.stringify(result));
  assert.equal(
    await fs.access(file).then(
      () => true,
      () => false,
    ),
    false,
  );
  assert.equal(
    posts.some(
      (post) =>
        post.type === "warning" &&
        /deletes or moves 1 file\(s\)/.test(post.message),
    ),
    false,
  );
});

test("the destructive warning says how to silence it", async () => {
  const root = await makeRoot("reptclip-destructive-setting-message-");
  await fs.writeFile(path.join(root, "a.txt"), "bye\n", "utf8");

  mount(root);
  clipboardQueue.push("block-type: write\na.txt\ndelete\n");
  await execute();

  const warning = posts.find((post) => post.type === "warning");
  assert.match(warning?.message ?? "", /silence this confirmation/i);
  assert.match(
    warning?.message ?? "",
    /reptclip\.confirmDestructiveOperations/,
  );
});

test("a move lists both paths in the confirmation", async () => {
  const root = await makeRoot("reptclip-destructive-move-");
  await fs.writeFile(path.join(root, "a.txt"), "move me\n", "utf8");

  mount(root);
  const original = fakeVscode.window.showWarningMessage;
  fakeVscode.window.showWarningMessage = async (message: string) => {
    posts.push({ type: "warning", message });
    return "Apply changes";
  };
  try {
    clipboardQueue.push("block-type: write\na.txt\nto\nb.txt\n");
    await execute();
  } finally {
    fakeVscode.window.showWarningMessage = original;
  }

  const warning = posts.find((post) => post.type === "warning");
  assert.match(warning?.message ?? "", /move a\.txt -> b\.txt/);
  assert.equal(
    await fs.readFile(path.join(root, "b.txt"), "utf8"),
    "move me\n",
  );
});

test("the destructive dialog caps the list and reports the remainder", async () => {
  const root = await makeRoot("reptclip-destructive-cap-");
  const names = Array.from({ length: 9 }, (_, index) => `f${index}.txt`);
  for (const name of names) {
    await fs.writeFile(path.join(root, name), "keep\n", "utf8");
  }

  mount(root);
  const body = names.map((name) => `${name}\ndelete`).join("\n\n");
  clipboardQueue.push(`block-type: write\n${body}\n`);
  await execute();

  const warning = posts.find((post) => post.type === "warning");
  assert.match(warning?.message ?? "", /deletes or moves 9 file\(s\)/);
  assert.match(warning?.message ?? "", /and 1 more/);
  for (const name of names) {
    assert.equal(await fs.readFile(path.join(root, name), "utf8"), "keep\n");
  }
});

test("a move into a protection file names the source in the ignore dialog", async () => {
  const root = await makeRoot("reptclip-move-protection-");
  await fs.writeFile(path.join(root, "a.txt"), "move me\n", "utf8");

  mount(root);
  const original = fakeVscode.window.showWarningMessage;
  fakeVscode.window.showWarningMessage = async (message: string) => {
    posts.push({ type: "warning", message });
    return "Verify and apply";
  };
  try {
    clipboardQueue.push("block-type: write\na.txt\nto\n.gitignore\n");
    await execute();
  } finally {
    fakeVscode.window.showWarningMessage = original;
  }

  const warning = posts.find((post) => post.type === "warning");
  assert.match(
    warning?.message ?? "",
    /modifies an ignore file \(\.gitignore\)[\s\S]*moves a\.txt -> \.gitignore[\s\S]*Verify the diff before applying/,
  );
  assert.equal(
    await fs.readFile(path.join(root, ".gitignore"), "utf8"),
    "move me\n",
  );
});

// Assembled so the repository's own prepush secret scan does not flag
// the fixture; the runtime value still has the full key shape.
const awsKey = ["AKIA", "ABCDEFGHIJKLMNOP"].join("");

const readState = () => ({ ...state, clipboard: true, outputFile: "" });

const runState = () => ({
  pattern: "*.ts",
  gitignore: true,
  diffFormat: false,
  files: true,
  attach: "*.ts",
  exclude: "",
  projectStructure: false,
  promptTail: false,
  clipboard: true,
  outputFile: "",
});

test("a secret is not written to the output file without asking", async () => {
  const root = await makeRoot("reptclip-secret-file-");
  await fs.writeFile(path.join(root, "a.txt"), `id: ${awsKey}\n`, "utf8");

  mount(root);
  configOverrides.set("copyToClipboard", false);
  configOverrides.set("outputFile", "out.md");
  clipboardQueue.push("block-type: read\ncat a.txt\n");
  // The secret dialog is dismissed (no answer queued): nothing may be written.
  await handler!({ type: "execute", state: readState() });

  const warning = posts.find((post) => post.type === "warning");
  assert.ok(warning, JSON.stringify(posts));
  assert.match(warning.message, /AWS access key/);
  assert.match(warning.message, /Write it anyway\?/);
  assert.equal(
    await fs.access(path.join(root, "out.md")).then(
      () => true,
      () => false,
    ),
    false,
    "the file is a sink and must be gated too",
  );
});

test("a failed save keeps the change undoable", async () => {
  const root = await makeRoot("reptclip-save-undo-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "save-one\n", "utf8");

  mount(root);
  configOverrides.set("previewBeforeApply", "never");
  failSave = true;
  clipboardQueue.push(writeBlock("a.txt", "save-one", "save-two"));
  await execute();

  const result = posts.find((post) => post.type === "executeResult");
  assert.match(result?.status ?? "", /could not save/);
  assert.equal(await fs.readFile(file, "utf8"), "save-one\n");
  const state = posts.filter((post) => post.type === "undoRedoState").at(-1);
  assert.equal(
    state?.canUndo,
    true,
    "the panel learns about the recovery entry",
  );

  // A faithful host: the edit lives in the buffer, the disk still has "before".
  fakeVscode.workspace.textDocuments = [
    {
      uri: { scheme: "file", fsPath: file, toString: () => `file://${file}` },
      isDirty: true,
      isClosed: false,
      version: 1,
      getText: () => "save-two\n",
    },
  ];
  // The edit landed; the recovery entry must let the user take it back.
  failSave = false;
  posts.length = 0;
  try {
    await handler!({ type: "undo" });
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
  const undone = posts.find((post) => post.type === "undoResult");
  assert.equal(undone?.ok, true, JSON.stringify(undone));
  assert.equal(await fs.readFile(file, "utf8"), "save-one\n");

  // The mark must not outlive the failure it describes: after Redo the disk
  // holds the applied text again, so the next Undo is a normal case and must
  // not warn about a "change on disk" the tool itself made.
  posts.length = 0;
  await handler!({ type: "redo" });
  assert.equal(
    posts.find((post) => post.type === "redoResult")?.ok,
    true,
    JSON.stringify(posts),
  );
  assert.equal(await fs.readFile(file, "utf8"), "save-two\n");
  posts.length = 0;
  await handler!({ type: "undo" });
  const second = posts.find((post) => post.type === "undoResult");
  assert.equal(second?.ok, true, JSON.stringify(second));
  assert.equal(await fs.readFile(file, "utf8"), "save-one\n");
});

test("a foreign write to a file with a failed save is still reported", async () => {
  const root = await makeRoot("reptclip-unsaved-foreign-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "third-before\n", "utf8");

  mount(root);
  configOverrides.set("previewBeforeApply", "never");
  failSave = true;
  clipboardQueue.push(writeBlock("a.txt", "third-before", "third-after"));
  await execute();
  assert.match(
    posts.find((post) => post.type === "executeResult")?.status ?? "",
    /could not save/,
  );

  // The buffer holds the applied text, but someone else wrote the disk after
  // the failed save: Undo would overwrite that write, so it must ask first.
  await fs.writeFile(file, "third-party\n", "utf8");
  fakeVscode.workspace.textDocuments = [
    {
      uri: { scheme: "file", fsPath: file, toString: () => `file://${file}` },
      isDirty: true,
      isClosed: false,
      version: 1,
      getText: () => "third-after\n",
    },
  ];
  failSave = false;
  posts.length = 0;
  modalAnswers.push(undefined);
  try {
    await handler!({ type: "undo" });
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
  const undone = posts.find((post) => post.type === "undoResult");
  assert.equal(undone?.ok, false, JSON.stringify(undone));
  assert.match(undone?.error ?? "", /changed on disk/);
  assert.equal(await fs.readFile(file, "utf8"), "third-party\n");
});

test("a user save after a failed save is not a foreign change", async () => {
  const root = await makeRoot("reptclip-save-user-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "user-one\n", "utf8");

  mount(root);
  configOverrides.set("previewBeforeApply", "never");
  failSave = true;
  clipboardQueue.push(writeBlock("a.txt", "user-one", "user-two"));
  await execute();
  assert.match(
    posts.find((post) => post.type === "executeResult")?.status ?? "",
    /could not save/,
  );

  // The user pressed Ctrl+S themselves: the disk now holds the applied text.
  await fs.writeFile(file, "user-two\n", "utf8");
  failSave = false;
  posts.length = 0;
  await handler!({ type: "undo" });

  const undone = posts.find((post) => post.type === "undoResult");
  assert.equal(undone?.ok, true, JSON.stringify(undone));
  assert.equal(
    posts.some((post) => post.type === "warning"),
    false,
    "a save the user made is not a foreign change",
  );
  assert.equal(await fs.readFile(file, "utf8"), "user-one\n");
});

test("undoing an unsaved creation asks before deleting a foreign write", async () => {
  const root = await makeRoot("reptclip-unsaved-create-");
  const file = path.join(root, "new.txt");
  await fs.writeFile(file, "foreign\n", "utf8");

  const { handleUndo } =
    require("./ReptClipViewProvider/undoRedo") as typeof import("./ReptClipViewProvider/undoRedo");
  const { CheckpointHistory } =
    require("./ReptClipViewProvider/history") as typeof import("./ReptClipViewProvider/history");
  const history = new CheckpointHistory();
  history.pushUndo(
    root,
    {
      files: [
        {
          relPath: "new.txt",
          before: undefined,
          after: "created\n",
          unsaved: true,
          diskAtFailure: "",
        },
      ],
    },
    "fingerprint",
  );

  const out: any[] = [];
  modalAnswers.push(undefined);
  await handleUndo(root, (message) => out.push(message), history);

  const undone = out.find((post) => post.type === "undoResult");
  assert.equal(undone?.ok, false, JSON.stringify(undone));
  assert.match(undone?.error ?? "", /changed on disk/);
  assert.equal(await fs.readFile(file, "utf8"), "foreign\n");
});

test("a failed creation's foreign write is not deleted", async () => {
  const root = await makeRoot("reptclip-create-foreign-");
  const file = path.join(root, "new.txt");

  mount(root);
  configOverrides.set("previewBeforeApply", "never");
  failSave = true;
  clipboardQueue.push(
    "block-type: write\nnew.txt\n<<<<<<< SEARCH\n=======\ncreated\n>>>>>>> REPLACE\n",
  );
  await execute();

  assert.match(
    posts.find((post) => post.type === "executeResult")?.status ?? "",
    /could not save/,
  );
  // The host created the empty file; the text stayed in the buffer.
  assert.equal(await fs.readFile(file, "utf8"), "");
  await fs.writeFile(file, "foreign\n", "utf8");

  const state = posts.filter((post) => post.type === "undoRedoState").at(-1);
  assert.equal(state?.canUndo, true);

  failSave = false;
  posts.length = 0;
  modalAnswers.push(undefined);
  await handler!({ type: "undo" });

  const undone = posts.find((post) => post.type === "undoResult");
  assert.equal(undone?.ok, false, JSON.stringify(undone));
  assert.match(undone?.error ?? "", /changed on disk/);
  assert.equal(await fs.readFile(file, "utf8"), "foreign\n");
});

test("an untouched failed creation stays undoable without a warning", async () => {
  const root = await makeRoot("reptclip-create-undo-");
  const file = path.join(root, "new.txt");

  mount(root);
  configOverrides.set("previewBeforeApply", "never");
  failSave = true;
  clipboardQueue.push(
    "block-type: write\nnew.txt\n<<<<<<< SEARCH\n=======\ncreated\n>>>>>>> REPLACE\n",
  );
  await execute();
  assert.equal(await fs.readFile(file, "utf8"), "");

  // The host keeps the applied text in the dirty buffer.
  const { resolveFile } =
    require("../core/diffApplier/paths") as typeof import("../core/diffApplier/paths");
  const applied = await resolveFile(root, "new.txt");
  fakeVscode.workspace.textDocuments = [
    {
      uri: {
        scheme: "file",
        fsPath: applied.absPath,
        toString: () => `file://${applied.absPath}`,
      },
      isDirty: true,
      isClosed: false,
      version: 1,
      getText: () => "created",
    },
  ];
  failSave = false;
  posts.length = 0;
  try {
    await handler!({ type: "undo" });
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }

  const undone = posts.find((post) => post.type === "undoResult");
  assert.equal(undone?.ok, true, JSON.stringify(undone));
  assert.equal(
    posts.some((post) => post.type === "warning"),
    false,
    "the untouched creation must not look like a foreign change",
  );
  assert.equal(
    await fs.access(file).then(
      () => true,
      () => false,
    ),
    false,
    "Undo removes the created file",
  );
});

test("a refused workspace edit does not claim nothing changed", async () => {
  const root = await makeRoot("reptclip-edit-refused-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "refuse-one\n", "utf8");

  mount(root);
  configOverrides.set("previewBeforeApply", "never");
  failApplyEdit = true;
  clipboardQueue.push(writeBlock("a.txt", "refuse-one", "refuse-two"));
  await execute();

  const result = posts.find((post) => post.type === "executeResult");
  assert.match(result?.status ?? "", /Some files may have changed/);
  assert.doesNotMatch(result?.status ?? "", /No files were changed/);
  assert.equal(await fs.readFile(file, "utf8"), "refuse-one\n");
  const state = posts.filter((post) => post.type === "undoRedoState").at(-1);
  assert.equal(
    state?.canUndo,
    false,
    "a refused edit records no recovery entry",
  );
});

test("a no-op block does not save an unchanged dirty buffer", async () => {
  const root = await makeRoot("reptclip-noop-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "same\n", "utf8");

  mount(root);
  configOverrides.set("previewBeforeApply", "never");
  fakeVscode.workspace.textDocuments = [
    {
      uri: { scheme: "file", fsPath: file, toString: () => `file://${file}` },
      isDirty: true,
      isClosed: false,
      version: 1,
      getText: () => "same\n",
    },
  ];
  try {
    clipboardQueue.push(writeBlock("a.txt", "same", "same"));
    await execute();
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }

  assert.equal(events.includes("edit"), false, "a no-op is not an edit");
  assert.match(
    posts.find((post) => post.type === "executeResult")?.status ?? "",
    /0 modified/,
  );
  const state = posts.filter((post) => post.type === "undoRedoState").at(-1);
  assert.equal(state?.canUndo, false, "a no-op does not push an undo entry");
  assert.equal(await fs.readFile(file, "utf8"), "same\n");
});

test("an accepted secret is written to the output file", async () => {
  const root = await makeRoot("reptclip-secret-file-ok-");
  await fs.writeFile(path.join(root, "a.txt"), `id: ${awsKey}\n`, "utf8");

  mount(root);
  configOverrides.set("copyToClipboard", false);
  configOverrides.set("outputFile", "out.md");
  modalAnswers.push("Write anyway");
  clipboardQueue.push("block-type: read\ncat a.txt\n");
  await handler!({ type: "execute", state: readState() });

  const written = await fs.readFile(path.join(root, "out.md"), "utf8");
  assert.match(written, /a\.txt/);
});

test("a context send is gated the same way when it writes a file", async () => {
  const root = await makeRoot("reptclip-secret-context-");
  await fs.writeFile(
    path.join(root, "secret.ts"),
    `const key = "${awsKey}";\n`,
    "utf8",
  );

  mount(root);
  configOverrides.set("copyToClipboard", false);
  configOverrides.set("outputFile", "out.md");
  await handler!({ type: "run", state: runState() });

  assert.ok(
    posts.some(
      (post) => post.type === "warning" && /AWS access key/.test(post.message),
    ),
    JSON.stringify(posts),
  );
  assert.equal(
    await fs.access(path.join(root, "out.md")).then(
      () => true,
      () => false,
    ),
    false,
  );
});

test("an unsaved remote document is still guarded", async () => {
  const remote = {
    uri: {
      scheme: "vscode-remote",
      fsPath: "C:/workspace/a.txt",
      toString: () => "vscode-remote://host/C:/workspace/a.txt",
    },
    isDirty: true,
    isClosed: false,
    version: 1,
    getText: () => "unsaved\n",
  };
  fakeVscode.workspace.textDocuments = [remote];
  try {
    const captured = captureBuffers();
    remote.version = 2;
    await assert.rejects(
      () => captured.assertCurrent(["C:/workspace/a.txt"]),
      /A file changed while the diff was being prepared/,
    );

    const closed = captureBuffers();
    remote.isClosed = true;
    await assert.rejects(
      () => closed.assertCurrent(["C:/workspace/a.txt"]),
      /closed while the diff was being prepared/,
    );
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
});

test("a repository cannot silence the secret prompt", async () => {
  const root = await makeRoot("reptclip-secret-scope-");
  await fs.writeFile(path.join(root, "a.txt"), `id: ${awsKey}\n`, "utf8");

  mount(root);
  configOverrides.set("copyToClipboard", false);
  configOverrides.set("outputFile", "out.md");
  // The workspace (a cloned repo) turns the prompt off; the global value is on.
  // The plain value is set too, so a pre-fix `config.get(...)` implementation
  // would see `false` and skip the prompt — the test then reddens.
  configOverrides.set("warnOnSecrets", false);
  configInspections.set("warnOnSecrets", {
    workspaceValue: false,
    globalValue: true,
  });
  clipboardQueue.push("block-type: read\ncat a.txt\n");
  await handler!({ type: "execute", state: readState() });

  assert.ok(
    posts.some((post) => post.type === "warning"),
    "the prompt still runs",
  );
  assert.equal(
    await fs.access(path.join(root, "out.md")).then(
      () => true,
      () => false,
    ),
    false,
  );
});

test("the secret gate reads the setting's provenance", () => {
  const { warnsOnSecrets } = require("./ReptClipViewProvider/secrets") as {
    warnsOnSecrets: (
      inspected:
        | {
            globalValue?: boolean;
            workspaceValue?: boolean;
            workspaceFolderValue?: boolean;
            defaultValue?: boolean;
          }
        | undefined,
    ) => boolean;
  };
  assert.equal(
    warnsOnSecrets({ workspaceValue: false, globalValue: true }),
    true,
    "a repository may turn the prompt on, never off",
  );
  assert.equal(
    warnsOnSecrets({
      workspaceFolderValue: false,
      workspaceValue: true,
      globalValue: false,
    }),
    true,
    "a folder cannot silence what the workspace turns on",
  );
  assert.equal(
    warnsOnSecrets({
      workspaceFolderValue: false,
      globalValue: true,
    }),
    true,
    "the folder value is a repository value too",
  );
  assert.equal(
    warnsOnSecrets({ workspaceValue: true, globalValue: false }),
    true,
    "turning it on is always allowed",
  );
  assert.equal(
    warnsOnSecrets({ workspaceValue: false, globalValue: false }),
    false,
    "the user's own choice still wins",
  );
  assert.equal(
    warnsOnSecrets({ globalValue: false }),
    false,
    "the user's global choice is honoured when no workspace overrides it",
  );
  assert.equal(warnsOnSecrets(undefined), true);
});

test("a read block that looks like it holds a secret is not copied until confirmed", async () => {
  const root = await makeRoot("reptclip-secret-read-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, `id: ${awsKey}\n`, "utf8");

  mount(root);
  clipboardQueue.push("block-type: read\ncat a.txt\n");
  await handler!({ type: "execute", state: readState() });

  const warning = posts.find((post) => post.type === "warning");
  assert.match(warning.message, /a\.txt \(AWS access key\)/);
  assert.match(warning.message, /Copy it anyway\?/);
  assert.doesNotMatch(warning.message, /AKIA/);
  assert.equal(clipboardWrites.length, 0);

  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, true, JSON.stringify(result));
  assert.match(result.status, /Cancelled/);
});

test("copying a read block after confirmation keeps the warning out of the payload", async () => {
  const root = await makeRoot("reptclip-secret-read-ok-");
  await fs.writeFile(path.join(root, "a.txt"), `id: ${awsKey}\n`, "utf8");

  mount(root);
  modalAnswers.push("Copy anyway");
  clipboardQueue.push("block-type: read\ncat a.txt\n");
  await handler!({ type: "execute", state: readState() });

  assert.equal(clipboardWrites.length, 1, JSON.stringify(clipboardWrites));
  assert.match(clipboardWrites[0], new RegExp(awsKey));
  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, false, JSON.stringify(result));
});

test("a read block without secrets is copied without asking", async () => {
  const root = await makeRoot("reptclip-secret-read-clean-");
  await fs.writeFile(path.join(root, "a.txt"), "hello\n", "utf8");

  mount(root);
  clipboardQueue.push("block-type: read\ncat a.txt\n");
  await handler!({ type: "execute", state: readState() });

  assert.equal(
    posts.some((post) => post.type === "warning"),
    false,
  );
  assert.equal(clipboardWrites.length, 1, JSON.stringify(clipboardWrites));
});

test("reptclip.warnOnSecrets off copies without asking", async () => {
  const root = await makeRoot("reptclip-secret-off-");
  await fs.writeFile(path.join(root, "a.txt"), `id: ${awsKey}\n`, "utf8");

  mount(root);
  configOverrides.set("warnOnSecrets", false);
  clipboardQueue.push("block-type: read\ncat a.txt\n");
  await handler!({ type: "execute", state: readState() });

  assert.equal(
    posts.some((post) => post.type === "warning"),
    false,
  );
  assert.equal(clipboardWrites.length, 1, JSON.stringify(clipboardWrites));
});

test("Context asks before copying a file that looks like it holds a secret", async () => {
  const root = await makeRoot("reptclip-secret-run-");
  await fs.writeFile(
    path.join(root, "a.ts"),
    `export const ${"apiKey"} = "abcd1234efgh5678";\n`,
    "utf8",
  );

  mount(root);
  await handler!({ type: "run", state: runState() });

  const warning = posts.find((post) => post.type === "warning");
  assert.match(warning.message, /a\.ts \(credential assignment\)/);
  assert.equal(clipboardWrites.length, 0);

  const result = posts.find((post) => post.type === "runResult");
  assert.equal(result?.ok, false, JSON.stringify(result));
  assert.match(result.error, /Cancelled/);
});

test("Context copies after confirmation", async () => {
  const root = await makeRoot("reptclip-secret-run-ok-");
  await fs.writeFile(
    path.join(root, "a.ts"),
    `export const ${"apiKey"} = "abcd1234efgh5678";\n`,
    "utf8",
  );

  mount(root);
  configOverrides.set("outputFile", "out.md");
  modalAnswers.push("Copy anyway");
  await handler!({
    type: "run",
    state: runState(),
  });

  assert.equal(clipboardWrites.length, 1, JSON.stringify(clipboardWrites));
  assert.match(clipboardWrites[0], /abcd1234efgh5678/);
  assert.match(
    await fs.readFile(path.join(root, "out.md"), "utf8"),
    /abcd1234/,
  );
  const result = posts.find((post) => post.type === "runResult");
  assert.equal(result?.ok, true, JSON.stringify(result));
});

test("a grep command that contains the searched secret is redacted from the dialog", async () => {
  const root = await makeRoot("reptclip-secret-grep-");
  await fs.writeFile(path.join(root, "a.txt"), `id: ${awsKey}\n`, "utf8");

  mount(root);
  clipboardQueue.push(`block-type: read\ngrep ${awsKey} a.txt\n`);
  await handler!({ type: "execute", state: readState() });

  const warning = posts.find((post) => post.type === "warning");
  assert.match(warning.message, /section name contains a match/);
  assert.doesNotMatch(warning.message, /AKIA/);
  assert.equal(clipboardWrites.length, 0);
});

test("cancelling a read block leaves the output file unwritten", async () => {
  const root = await makeRoot("reptclip-secret-out-read-");
  await fs.writeFile(path.join(root, "a.txt"), `id: ${awsKey}\n`, "utf8");

  mount(root);
  configOverrides.set("outputFile", "out.md");
  clipboardQueue.push("block-type: read\ncat a.txt\n");
  await handler!({
    type: "execute",
    state: readState(),
  });

  assert.equal(clipboardWrites.length, 0);
  assert.equal(
    await fs.access(path.join(root, "out.md")).then(
      () => true,
      () => false,
    ),
    false,
  );
});

test("confirming a read block writes the output file too", async () => {
  const root = await makeRoot("reptclip-secret-out-read-ok-");
  await fs.writeFile(path.join(root, "a.txt"), `id: ${awsKey}\n`, "utf8");

  mount(root);
  configOverrides.set("outputFile", "out.md");
  modalAnswers.push("Copy anyway");
  clipboardQueue.push("block-type: read\ncat a.txt\n");
  await handler!({
    type: "execute",
    state: readState(),
  });

  assert.match(await fs.readFile(path.join(root, "out.md"), "utf8"), /AKIA/);
});

test("cancelling Context leaves the output file unwritten", async () => {
  const root = await makeRoot("reptclip-secret-out-run-");
  await fs.writeFile(
    path.join(root, "a.ts"),
    `export const ${"apiKey"} = "abcd1234efgh5678";\n`,
    "utf8",
  );

  mount(root);
  configOverrides.set("outputFile", "out.md");
  await handler!({
    type: "run",
    state: runState(),
  });

  assert.equal(clipboardWrites.length, 0);
  assert.equal(
    await fs.access(path.join(root, "out.md")).then(
      () => true,
      () => false,
    ),
    false,
  );
});

test("an outline block copies the symbol map instead of the file", async () => {
  const root = await makeRoot("reptclip-outline-block-");
  const file = path.join(root, "a.ts");
  await fs.writeFile(file, "const x = 1;\n".repeat(400), "utf8");

  mount(root);
  outlineSymbols = [{ name: "x", kind: 12, range: { start: { line: 0 } } }];
  clipboardQueue.push("block-type: read\noutline a.ts\n");

  await executeRead();

  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, false, JSON.stringify(result));
  assert.match(
    clipboardWrites.at(-1) ?? "",
    /## outline a\.ts\n\n```\nvariable x :1\n```/,
  );
  assert.doesNotMatch(clipboardWrites.at(-1) ?? "", /const x = 1;/);
  assert.match(
    result.status,
    /^Context copied to clipboard\. 1 file\(s\) attached/,
  );
});

test("an outline block without a language server returns just a note", async () => {
  const root = await makeRoot("reptclip-outline-fallback-");
  await fs.writeFile(path.join(root, "notes.txt"), "plain text\n", "utf8");

  mount(root);
  clipboardQueue.push("block-type: read\noutline notes.txt\n");

  await executeRead();

  const copied = clipboardWrites.at(-1) ?? "";
  assert.match(copied, /No symbol outline is available for this file/);
  assert.doesNotMatch(copied, /plain text/);
});

test("a read-lines in a later click notices the file moved since its outline", async () => {
  const root = await makeRoot("reptclip-outline-stale-");
  const file = path.join(root, "a.ts");
  await fs.writeFile(file, "one\ntwo\n", "utf8");

  mount(root);
  outlineSymbols = [{ name: "two", kind: 11, range: { start: { line: 1 } } }];
  clipboardQueue.push("block-type: read\noutline a.ts\n");
  await executeRead();
  assert.doesNotMatch(clipboardWrites.at(-1) ?? "", /NOTE:/);

  // Same line count, different text: the map's numbers still point at line 2,
  // but they no longer describe the same declaration.
  await fs.writeFile(file, "ONE\ntwo\n", "utf8");
  clipboardQueue.push("block-type: read\nread-lines a.ts 1 2\n");
  await executeRead();

  assert.match(
    clipboardWrites.at(-1) ?? "",
    /> NOTE: this file changed since its outline/,
  );
});

test("a second Execute click retries the block after an error", async () => {
  const root = await makeRoot("reptclip-retry-error-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "x\n", "utf8");

  mount(root);
  // The SEARCH text is absent, so the write fails and the error goes to the
  // clipboard — the state a second click used to choke on.
  clipboardQueue.push(writeBlock("a.txt", "one", "two"));
  await execute();

  const failed = posts.filter((post) => post.type === "executeResult").at(-1);
  assert.equal(failed?.isError, true, JSON.stringify(failed));
  const errorText = clipboardWrites.at(-1) ?? "";
  assert.match(errorText, /^Not applied\. No files were changed\./);

  // The user fixes the file and clicks Execute again without touching the
  // clipboard: the remembered block runs instead of the error being parsed.
  await fs.writeFile(file, "one\n", "utf8");
  clipboardQueue.push(errorText);
  await execute();

  const result = posts.filter((post) => post.type === "executeResult").at(-1);
  assert.equal(result?.isError, false, JSON.stringify(result));
  assert.equal(await fs.readFile(file, "utf8"), "two\n");
});

test("a different clipboard runs the new block, not the remembered one", async () => {
  const root = await makeRoot("reptclip-retry-new-block-");
  const first = path.join(root, "a.txt");
  const second = path.join(root, "b.txt");
  await fs.writeFile(first, "one\n", "utf8");
  await fs.writeFile(second, "one\n", "utf8");

  mount(root);
  clipboardQueue.push(writeBlock("a.txt", "one", "two"));
  await execute();
  clipboardQueue.push(writeBlock("b.txt", "one", "two"));
  await execute();

  assert.equal(await fs.readFile(first, "utf8"), "two\n");
  assert.equal(await fs.readFile(second, "utf8"), "two\n");
  const result = posts.filter((post) => post.type === "executeResult").at(-1);
  assert.equal(result?.isError, false, JSON.stringify(result));
});

test("a parse error forgets the retry instead of reviving an older block", async () => {
  const root = await makeRoot("reptclip-retry-cleared-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "one\n", "utf8");

  mount(root);
  clipboardQueue.push("block-type: read\ncat a.txt\n");
  await executeRead();
  const contextOutput = clipboardWrites.at(-1) ?? "";

  // Something that is neither a block nor our last output clears the record.
  clipboardQueue.push("not a block");
  await execute();
  assert.match(
    clipboardWrites.at(-1) ?? "",
    /must start with "block-type: read"/,
  );

  // The old output is in the clipboard again. Without the clear it would match
  // and replay the cat block; it must be parsed as a block and fail.
  clipboardQueue.push(contextOutput);
  await execute();
  const result = posts.filter((post) => post.type === "executeResult").at(-1);
  assert.equal(result?.isError, true, JSON.stringify(result));
  assert.match(result.status, /must start with "block-type: read"/);
});

test("re-running a successful write still asks before applying again", async () => {
  const root = await makeRoot("reptclip-retry-write-guard-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "one\ntwo\n", "utf8");

  mount(root);
  clipboardQueue.push(writeBlock("a.txt", "one", "ONE"));
  await execute();
  assert.equal(await fs.readFile(file, "utf8"), "ONE\ntwo\n");

  // The summary is now on the clipboard; a second click is a retry, but the
  // diff was already applied, so the existing guard must speak first.
  clipboardQueue.push(clipboardWrites.at(-1) ?? "");
  await execute();

  const warning = posts.find((post) => post.type === "warning");
  assert.match(warning?.message ?? "", /same diff as the last one/);
  const result = posts.filter((post) => post.type === "executeResult").at(-1);
  assert.match(result.status, /already applied/);
  assert.equal(await fs.readFile(file, "utf8"), "ONE\ntwo\n");
});

test("a retry never crosses projects", async () => {
  const firstRoot = await makeRoot("reptclip-retry-project-a-");
  const secondRoot = await makeRoot("reptclip-retry-project-b-");
  await fs.writeFile(path.join(firstRoot, "a.txt"), "one\n", "utf8");
  await fs.writeFile(path.join(secondRoot, "b.txt"), "one\n", "utf8");

  mount(firstRoot);
  clipboardQueue.push("block-type: read\ncat a.txt\n");
  await executeRead();
  const firstOutput = clipboardWrites.at(-1) ?? "";

  mount(secondRoot);
  clipboardQueue.push(firstOutput);
  await execute();

  // The first project's output is not a block in the second project, and the
  // first project's block must not run here.
  const result = posts.filter((post) => post.type === "executeResult").at(-1);
  assert.equal(result?.isError, true, JSON.stringify(result));
  assert.match(result.status, /must start with "block-type: read"/);
});

test("a second click after a successful read repeats it", async () => {
  const root = await makeRoot("reptclip-retry-read-");
  await fs.writeFile(path.join(root, "a.txt"), "one\ntwo\n", "utf8");

  mount(root);
  clipboardQueue.push("block-type: read\ncat a.txt\n");
  await executeRead();

  const output = clipboardWrites.at(-1) ?? "";
  assert.match(output, /one\ntwo/);

  // The context is on the clipboard; clicking Execute again must repeat the
  // read instead of parsing the context as a block.
  clipboardQueue.push(output);
  await execute();
  const result = posts.filter((post) => post.type === "executeResult").at(-1);
  assert.equal(result?.isError, false, JSON.stringify(result));
  assert.match(result.status, /file\(s\) attached/);
});

test("a Windows clipboard that returns CRLF still retries", async () => {
  const root = await makeRoot("reptclip-retry-crlf-");
  await fs.writeFile(path.join(root, "a.txt"), "one\ntwo\n", "utf8");

  mount(root);
  clipboardQueue.push("block-type: read\ncat a.txt\n");
  await executeRead();
  const output = clipboardWrites.at(-1) ?? "";

  // Windows puts CRLF on the clipboard, so the bytes read back differ from the
  // bytes written even though the text is the same.
  clipboardQueue.push(output.replace(/\n/g, "\r\n"));
  await execute();
  const result = posts.filter((post) => post.type === "executeResult").at(-1);
  assert.equal(result?.isError, false, JSON.stringify(result));
});

test("a run that copied nothing forgets the retry", async () => {
  const root = await makeRoot("reptclip-retry-no-copy-");
  await fs.writeFile(path.join(root, "a.txt"), "one\n", "utf8");

  mount(root);
  clipboardQueue.push("block-type: read\ncat a.txt\n");
  await executeRead();
  const output = clipboardWrites.at(-1) ?? "";
  assert.ok(output.length > 0);

  // With Copy to clipboard off nothing lands there, so the old output must
  // stop being a retry key.
  const original = fakeVscode.workspace.getConfiguration;
  fakeVscode.workspace.getConfiguration = () => ({
    get: (key: string, fallback: unknown) =>
      key === "copyToClipboard" ? false : fallback,
  });
  try {
    clipboardQueue.push("block-type: read\ncat a.txt\n");
    await executeRead();
  } finally {
    fakeVscode.workspace.getConfiguration = original;
  }

  clipboardQueue.push(output);
  await execute();
  const result = posts.filter((post) => post.type === "executeResult").at(-1);
  assert.equal(result?.isError, true, JSON.stringify(result));
  assert.match(result.status, /must start with "block-type: read"/);
});

test("a trailing separator does not split the retry record", async () => {
  const root = await makeRoot("reptclip-retry-slash-");
  await fs.writeFile(path.join(root, "a.txt"), "one\n", "utf8");

  mount(root + path.sep);
  clipboardQueue.push("block-type: read\ncat a.txt\n");
  await executeRead();
  const output = clipboardWrites.at(-1) ?? "";

  // The same folder opened as `C:\repo\` and `C:\repo` must be one record.
  mount(root);
  clipboardQueue.push(output);
  await execute();
  const result = posts.filter((post) => post.type === "executeResult").at(-1);
  assert.equal(result?.isError, false, JSON.stringify(result));
});

test(
  "case-different roots share the retry record on Windows",
  { skip: process.platform !== "win32" },
  async () => {
    const root = await makeRoot("reptclip-retry-case-");
    await fs.writeFile(path.join(root, "a.txt"), "one\n", "utf8");

    mount(root);
    clipboardQueue.push("block-type: read\ncat a.txt\n");
    await executeRead();
    const output = clipboardWrites.at(-1) ?? "";

    mount(root.toUpperCase());
    clipboardQueue.push(output);
    await execute();
    const result = posts.filter((post) => post.type === "executeResult").at(-1);
    assert.equal(result?.isError, false, JSON.stringify(result));
  },
);

test("a stale click does not clear a newer retry record", () => {
  const root = path.join("retry-unit-project");

  lastExecution.rememberExecution(root, "old block", "old output");
  const seen = lastExecution.peekExecution(root);
  assert.deepEqual(seen, { block: "old block", output: "old output" });

  // A concurrent click finishes and writes a newer record while this click is
  // waiting on project state.
  lastExecution.rememberExecution(root, "new block", "new output");

  // This click fails and clears only what it saw; the newer record survives.
  lastExecution.clearExecution(root, seen);
  assert.deepEqual(lastExecution.peekExecution(root), {
    block: "new block",
    output: "new output",
  });

  // A click that saw nothing must not delete a record another click wrote.
  lastExecution.clearExecution(root, undefined);
  assert.deepEqual(lastExecution.peekExecution(root), {
    block: "new block",
    output: "new output",
  });

  lastExecution.clearExecution(root, lastExecution.peekExecution(root));
  assert.equal(lastExecution.peekExecution(root), undefined);
});

test("project keys keep a root path meaningful", () => {
  assert.equal(projectKey("/"), "/");
  assert.equal(projectKey("/tmp/project///"), "/tmp/project");
  if (process.platform === "win32") {
    // "C:" is drive-relative; the volume root must stay "C:\".
    assert.equal(projectKey("C:\\"), "c:\\");
    assert.equal(projectKey("C:\\Repo\\"), "c:\\repo");
  }
});

test("a click resolves the record it saw, not a newer one", () => {
  const root = path.join("retry-unit-snapshot");
  lastExecution.rememberExecution(root, "old block", "old output");
  const seen = lastExecution.peekExecution(root);
  lastExecution.rememberExecution(root, "new block", "new output");

  // A clipboard equal to the newer record's output must not run it: this
  // click never saw that record, so the text is parsed as a block and fails.
  assert.equal(
    lastExecution.resolveExecution("new output", seen),
    "new output",
  );
  assert.equal(lastExecution.resolveExecution("old output", seen), "old block");
  assert.equal(
    lastExecution.resolveExecution("new output", undefined),
    "new output",
  );
});

test("a clipboard read failure posts an error instead of hanging", async () => {
  const root = await makeRoot("reptclip-clipboard-read-error-");
  mount(root);
  clipboardReadError = "access denied";

  await execute();

  const result = posts.filter((post) => post.type === "executeResult").at(-1);
  assert.equal(result?.isError, true, JSON.stringify(result));
  assert.match(result.status, /Could not read the clipboard: access denied/);
});

test("a clipboard write failure still reports a result", async () => {
  const root = await makeRoot("reptclip-clipboard-write-error-");
  await fs.writeFile(path.join(root, "a.txt"), "one\n", "utf8");
  mount(root);
  clipboardQueue.push("block-type: read\ncat a.txt\n");
  clipboardWriteError = "clipboard busy";

  await execute();

  const result = posts.filter((post) => post.type === "executeResult").at(-1);
  assert.equal(result?.isError, true, JSON.stringify(result));
  assert.match(result.status, /could not be delivered/);
});

test("a copy failure after a successful write does not deny the write", async () => {
  const root = await makeRoot("reptclip-apply-copy-error-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "one\n", "utf8");
  mount(root);
  clipboardQueue.push(writeBlock("a.txt", "one", "two"));
  clipboardWriteError = "clipboard busy";

  await execute();
  clipboardWriteError = undefined;

  const result = posts.filter((post) => post.type === "executeResult").at(-1);
  assert.equal(result?.isError, false, JSON.stringify(result));
  assert.match(result.status, /Applied: 1 modified/);
  assert.match(result.status, /could not be copied/);
  assert.equal(await fs.readFile(file, "utf8"), "two\n");
});

test("a fingerprint failure after a write reports the edit, not 'nothing changed'", async () => {
  const root = await makeRoot("reptclip-apply-fingerprint-error-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "one\n", "utf8");
  mount(root);
  configOverrides.set("storeProjectState", true);
  clipboardQueue.push(writeBlock("a.txt", "one", "two"));
  await breakFingerprintStore(root);

  await execute();

  const result = posts.filter((post) => post.type === "executeResult").at(-1);
  assert.equal(result?.isError, false, JSON.stringify(result));
  assert.match(result.status, /Applied: 1 modified/);
  assert.match(result.status, /could not be recorded/);
  assert.doesNotMatch(result.status, /No files were changed/);
  assert.equal(await fs.readFile(file, "utf8"), "two\n");
});

test("a rejected run clears the record it saw", async () => {
  const root = await makeRoot("reptclip-retry-rejected-");
  await fs.writeFile(path.join(root, "a.txt"), "one\n", "utf8");
  await fs.writeFile(path.join(root, "b.txt"), "two\n", "utf8");

  mount(root);
  clipboardQueue.push("block-type: read\ncat a.txt\n");
  await executeRead();
  const firstOutput = clipboardWrites.at(-1) ?? "";

  // A second read succeeds but every clipboard write fails, so the run rejects
  // without returning copiedText — nothing was recorded for it.
  clipboardWriteError = "clipboard busy";
  clipboardQueue.push("block-type: read\ncat b.txt\n");
  await execute();
  clipboardWriteError = undefined;

  // The record must be gone: the old output is parsed as a block, not replayed.
  clipboardQueue.push(firstOutput);
  await execute();
  const result = posts.filter((post) => post.type === "executeResult").at(-1);
  assert.equal(result?.isError, true, JSON.stringify(result));
  assert.match(result.status, /must start with "block-type: read"/);
});

test("re-applying an undone block does not warn", async () => {
  const root = await makeRoot("reptclip-undo-reapply-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "one\n", "utf8");

  mount(root);
  clipboardQueue.push(writeBlock("a.txt", "one", "two"));
  await execute();
  assert.equal(await fs.readFile(file, "utf8"), "two\n");

  await handler!({ type: "undo" });
  assert.equal(await fs.readFile(file, "utf8"), "one\n");

  // The same block again: undo removed the edit, so the guard must not fire.
  clipboardQueue.push(writeBlock("a.txt", "one", "two"));
  await execute();

  const warning = posts.find(
    (post) => post.type === "warning" && /same diff/.test(post.message),
  );
  assert.equal(warning, undefined, JSON.stringify(warning));
  assert.equal(await fs.readFile(file, "utf8"), "two\n");
});

test("a redo restores the already-applied guard", async () => {
  const root = await makeRoot("reptclip-redo-guard-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "one\n", "utf8");

  mount(root);
  clipboardQueue.push(writeBlock("a.txt", "one", "two"));
  await execute();
  await handler!({ type: "undo" });
  await handler!({ type: "redo" });
  assert.equal(await fs.readFile(file, "utf8"), "two\n");

  // Redo applied the diff again, so a re-apply is a duplicate and must ask.
  clipboardQueue.push(writeBlock("a.txt", "one", "two"));
  await execute();

  const warning = posts.find(
    (post) => post.type === "warning" && /same diff/.test(post.message),
  );
  assert.ok(warning, "the redo did not restore the guard");
  assert.equal(await fs.readFile(file, "utf8"), "two\n");
});

test("a failed fingerprint clear does not fail a completed undo", async () => {
  const root = await makeRoot("reptclip-undo-bookkeeping-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "one\n", "utf8");
  mount(root);
  configOverrides.set("storeProjectState", true);
  clipboardQueue.push(writeBlock("a.txt", "one", "two"));
  await execute();

  // The files are restored first; the fingerprint write fails afterwards.
  await breakFingerprintStore(root);
  await handler!({ type: "undo" });

  const undo = posts.filter((post) => post.type === "undoResult").at(-1);
  assert.equal(undo?.ok, true, JSON.stringify(undo));
  assert.equal(await fs.readFile(file, "utf8"), "one\n");
  const state = posts.filter((post) => post.type === "undoRedoState").at(-1);
  assert.equal(state?.canUndo, false);
  assert.equal(state?.canRedo, true);
});

test("a failed fingerprint restore does not fail a completed redo", async () => {
  const root = await makeRoot("reptclip-redo-bookkeeping-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "one\n", "utf8");
  mount(root);
  configOverrides.set("storeProjectState", true);
  clipboardQueue.push(writeBlock("a.txt", "one", "two"));
  await execute();
  await handler!({ type: "undo" });

  // The redo applies the snapshot, then the fingerprint write fails.
  await breakFingerprintStore(root);
  await handler!({ type: "redo" });

  const redo = posts.filter((post) => post.type === "redoResult").at(-1);
  assert.equal(redo?.ok, true, JSON.stringify(redo));
  assert.equal(await fs.readFile(file, "utf8"), "two\n");
  const state = posts.filter((post) => post.type === "undoRedoState").at(-1);
  assert.equal(state?.canUndo, true);
  assert.equal(state?.canRedo, false);
});

test("a block that names one file twice reports one attached file", async () => {
  const root = await makeRoot("reptclip-outline-same-file-");
  const file = path.join(root, "a.ts");
  await fs.writeFile(file, "one\ntwo\nthree\n", "utf8");

  mount(root);
  outlineSymbols = [{ name: "two", kind: 11, range: { start: { line: 1 } } }];
  clipboardQueue.push("block-type: read\noutline a.ts\nread-lines a.ts 1 2\n");

  await executeRead();

  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, false, JSON.stringify(result));
  assert.match(
    result.status,
    /^Context copied to clipboard\. 1 file\(s\) attached/,
  );
  assert.doesNotMatch(result.status, /2 file\(s\) attached/);
});

test("an auto preview opens a diff and Cancel writes nothing", async () => {
  const root = await makeRoot("reptclip-preview-panel-no-");
  const file = path.join(root, "a.js");
  await fs.writeFile(file, "if (value) {\n    run(value);\n}\n", "utf8");

  mount(root);
  configOverrides.set("previewBeforeApply", "auto");
  clipboardQueue.push(
    writeBlock(
      "a.js",
      "if (value) {\nrun(value);\n}",
      "if (value) {\n    stop(value);\n}",
    ),
  );

  const running = execute();
  await waitForPreview(root);
  assert.ok(events.includes("vscode.changes"), events.join(","));
  await closePreviewTabs();
  await running;

  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, true, JSON.stringify(result));
  assert.match(result.status, /Cancelled: nothing was applied\./);
  assert.equal(
    await fs.readFile(file, "utf8"),
    "if (value) {\n    run(value);\n}\n",
  );
});

test("an auto preview applies after Apply", async () => {
  const root = await makeRoot("reptclip-preview-panel-yes-");
  const file = path.join(root, "a.js");
  await fs.writeFile(file, "if (value) {\n    run(value);\n}\n", "utf8");

  mount(root);
  configOverrides.set("previewBeforeApply", "auto");
  clipboardQueue.push(
    writeBlock(
      "a.js",
      "if (value) {\nrun(value);\n}",
      "if (value) {\n    stop(value);\n}",
    ),
  );

  const running = execute();
  await waitForPreview(root);
  assert.ok(events.includes("vscode.changes"), events.join(","));
  await handler!({ type: "applyPreview", session: previewSession ?? 0 });
  await running;

  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, false, JSON.stringify(result));
  assert.match(clipboardWrites[0], /^Applied: 1 modified/);
  assert.equal(
    await fs.readFile(file, "utf8"),
    "if (value) {\n    stop(value);\n}\n",
  );
});

test("an auto preview applies hand-edited text from the diff editor", async () => {
  const root = await makeRoot("reptclip-preview-edit-apply-");
  const file = path.join(root, "a.js");
  await fs.writeFile(file, "if (value) {\n    run(value);\n}\n", "utf8");

  mount(root);
  configOverrides.set("previewBeforeApply", "auto");
  clipboardQueue.push(
    writeBlock(
      "a.js",
      "if (value) {\nrun(value);\n}",
      "if (value) {\n    stop(value);\n}",
    ),
  );

  const running = execute();
  await waitForPreview(root);
  assert.ok(events.includes("vscode.changes"), events.join(","));

  // Stand in for the user typing into the diff editor's "after" document.
  const after = previewTabs[0].input.textDiffs[0].modified;
  fakeVscode.workspace.textDocuments = [
    {
      uri: after,
      getText: () => "if (value) {\n    stop(value); // hand-edited\n}\n",
      isDirty: true,
      save: async () => true,
    },
  ];

  try {
    await handler!({ type: "applyPreview" });
    await running;
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }

  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, false, JSON.stringify(result));
  // The hand-edited text was written, not the diff's own REPLACE text.
  assert.equal(
    await fs.readFile(file, "utf8"),
    "if (value) {\n    stop(value); // hand-edited\n}\n",
  );
  assert.match(
    clipboardWrites.at(-1) ?? "",
    /Edited in the preview before applying: a\.js/,
  );
});

test("the preview keeps the destructive warning", async () => {
  const root = await makeRoot("reptclip-preview-panel-del-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "keep\n", "utf8");

  mount(root);
  configOverrides.set("previewBeforeApply", "auto");
  modalAnswers.push("Apply changes");
  clipboardQueue.push("block-type: write\na.txt\ndelete\n");

  const running = execute();
  await waitForPreview(root);
  await handler!({ type: "applyPreview", session: previewSession ?? 0 });
  await running;

  assert.ok(events.includes("vscode.changes"), events.join(","));
  const warning = posts.find((post) => post.type === "warning");
  assert.match(
    warning?.message ?? "",
    /deletes or moves 1 file\(s\)[\s\S]*delete a\.txt/,
  );
  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, false, JSON.stringify(result));
  assert.equal(
    await fs.access(file).then(
      () => true,
      () => false,
    ),
    false,
  );
});

test("a destructive preview that is not confirmed deletes nothing", async () => {
  const root = await makeRoot("reptclip-preview-panel-del-decline-");
  const file = path.join(root, "a.txt");
  await fs.writeFile(file, "keep\n", "utf8");

  mount(root);
  configOverrides.set("previewBeforeApply", "auto");
  clipboardQueue.push("block-type: write\na.txt\ndelete\n");

  const running = execute();
  await waitForPreview(root);
  await handler!({ type: "applyPreview", session: previewSession ?? 0 });
  await running;

  assert.ok(events.includes("vscode.changes"), events.join(","));
  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, true, JSON.stringify(result));
  assert.match(
    result.status,
    /Cancelled: delete a\.txt\. Nothing was applied\./,
  );
  assert.equal(await fs.readFile(file, "utf8"), "keep\n");
});

test("a multi-file fallback names the unseen files before applying", async () => {
  const root = await makeRoot("reptclip-preview-fallback-");
  const names = ["a.txt", "b.txt", "c.txt", "d.txt"];
  for (const name of names) {
    await fs.writeFile(path.join(root, name), "one\n", "utf8");
  }

  mount(root);
  configOverrides.set("previewBeforeApply", "auto");
  failChanges = true;
  modalAnswers.push("Apply all");
  clipboardQueue.push(
    `block-type: write\n${names
      .map((name) => block(name, "one", "two"))
      .join("\n\n")}`,
  );

  const running = execute();
  await waitForPreview(root);
  await handler!({ type: "applyPreview", session: previewSession ?? 0 });
  await running;

  const warning = posts.find((post) => post.type === "warning");
  assert.match(warning?.message ?? "", /b\.txt[\s\S]*c\.txt[\s\S]*d\.txt/);
  assert.doesNotMatch(warning?.message ?? "", /a\.txt/);
  const result = posts.find((post) => post.type === "executeResult");
  assert.equal(result?.isError, false, JSON.stringify(result));
  for (const name of names) {
    assert.equal(await fs.readFile(path.join(root, name), "utf8"), "two\n");
  }
});

test("runFiles copies only the matched files, without scaffolding", async () => {
  const root = await makeRoot("reptclip-run-files-");
  await fs.writeFile(path.join(root, "a.ts"), "export const a = 1;\n", "utf8");
  await fs.writeFile(path.join(root, "README.md"), "NOT-MATCHED\n", "utf8");

  mount(root);
  await handler!({
    type: "runFiles",
    state: { ...runState(), diffFormat: true, projectStructure: true },
  });

  assert.equal(clipboardWrites.length, 1, JSON.stringify(clipboardWrites));
  const copied = clipboardWrites[0];
  assert.match(copied, /export const a = 1;/);
  assert.doesNotMatch(copied, /NOT-MATCHED/);
  assert.doesNotMatch(copied, /AI instructions/);
  assert.doesNotMatch(copied, /Project struct/);
  assert.match(copied, /# Prompt\s*$/);

  const result = posts.find((post) => post.type === "runResult");
  assert.equal(result?.ok, true, JSON.stringify(result));
  assert.equal(result.filesOnly, true);
  assert.equal(result.fileCount, 1);
  assert.equal(result.structureFileCount, undefined);
  assert.equal(result.copiedToClipboard, true);
  assert.ok(result.tokenCount > 0);
});

test("a plain run is not marked files-only", async () => {
  const root = await makeRoot("reptclip-run-not-files-only-");
  await fs.writeFile(path.join(root, "a.ts"), "export const a = 1;\n", "utf8");

  mount(root);
  await handler!({ type: "run", state: runState() });

  const result = posts.find((post) => post.type === "runResult");
  assert.equal(result?.ok, true, JSON.stringify(result));
  assert.equal(result.filesOnly, false);
  assert.equal(typeof result.structureFileCount, "number");
});

test("runFiles with no matching files reports an error and leaves the clipboard alone", async () => {
  const root = await makeRoot("reptclip-run-files-none-");
  await fs.writeFile(path.join(root, "a.ts"), "export const a = 1;\n", "utf8");

  mount(root);
  await handler!({
    type: "runFiles",
    state: { ...runState(), attach: "nothing-matches-this.xyz" },
  });

  assert.equal(clipboardWrites.length, 0, JSON.stringify(clipboardWrites));
  const result = posts.find((post) => post.type === "runResult");
  assert.equal(result?.ok, false, JSON.stringify(result));
  assert.match(result.error, /No files match/);
});

test("runFiles still asks before copying a file that looks like it holds a secret", async () => {
  const root = await makeRoot("reptclip-run-files-secret-");
  await fs.writeFile(
    path.join(root, "a.ts"),
    `export const ${"apiKey"} = "abcd1234efgh5678";\n`,
    "utf8",
  );

  mount(root);
  await handler!({ type: "runFiles", state: runState() });

  const warning = posts.find((post) => post.type === "warning");
  assert.match(warning.message, /a\.ts \(credential assignment\)/);
  assert.equal(clipboardWrites.length, 0);
  const result = posts.find((post) => post.type === "runResult");
  assert.equal(result?.ok, false, JSON.stringify(result));
  assert.match(result.error, /Cancelled/);
});

test("an Apply for a different preview cannot approve the current one", async () => {
  const root = await makeRoot("reptclip-preview-identity-");
  const file = path.join(root, "a.js");
  const before = "if (value) {\n    run(value);\n}\n";
  const after = "if (value) {\n    stop(value);\n}\n";
  await fs.writeFile(file, before, "utf8");

  mount(root);
  configOverrides.set("previewBeforeApply", "auto");
  clipboardQueue.push(
    writeBlock("a.js", "if (value) {\nrun(value);\n}", "if (value) {\n    stop(value);\n}"),
  );

  const running = execute();
  await waitForPreview(root);
  const shown = previewSession;
  assert.equal(typeof shown, "number", "the panel learns the preview identity");

  posts.length = 0;
  await handler!({ type: "applyPreview", session: (shown ?? 0) + 1 });

  assert.equal(
    await fs.readFile(file, "utf8"),
    before,
    "a stale Apply must not write a preview the user never saw",
  );
  const sync = posts.find(
    (post) => post.type === "previewState" && post.pending === true,
  );
  assert.ok(sync, "the panel is resynchronised with the preview still pending");
  assert.equal(sync?.session, shown, "resync carries the live preview identity");
  const refused = posts.find((post) => post.type === "executeResult");
  assert.match(refused?.status ?? "", /preview changed/i);

  await handler!({ type: "applyPreview", session: shown ?? 0 });
  await running;
  assert.equal(await fs.readFile(file, "utf8"), after);
});

test("an Apply without a session fails closed in the handler", async () => {
  const root = await makeRoot("reptclip-preview-no-session-");
  const file = path.join(root, "a.js");
  const before = "if (value) {\n    run(value);\n}\n";
  const after = "if (value) {\n    stop(value);\n}\n";
  await fs.writeFile(file, before, "utf8");

  mount(root);
  configOverrides.set("previewBeforeApply", "auto");
  clipboardQueue.push(
    writeBlock("a.js", "if (value) {\nrun(value);\n}", "if (value) {\n    stop(value);\n}"),
  );

  const running = execute();
  await waitForPreview(root);
  assert.equal(typeof previewSession, "number", "the panel learned the identity");

  posts.length = 0;
  await handler!({ type: "applyPreview" });
  // The settle continues in a microtask; reading immediately would pass even
  // if a rejected click had scheduled the write. Wait past that boundary.
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.equal(
    await fs.readFile(file, "utf8"),
    before,
    "a click with no session must not write",
  );
  // A busy writer may return without a status post; the invariant is the
  // disk: no session, no write. The status message is not part of the guard.

  await handler!({ type: "applyPreview", session: previewSession ?? 0 });
  await running;
  assert.equal(await fs.readFile(file, "utf8"), after);
});

test("both init paths carry the pending preview identity", async () => {
  const root = await makeRoot("reptclip-preview-init-identity-");
  const file = path.join(root, "a.js");
  await fs.writeFile(file, "if (value) {\n    run(value);\n}\n", "utf8");

  mount(root);
  configOverrides.set("previewBeforeApply", "auto");
  clipboardQueue.push(
    writeBlock("a.js", "if (value) {\nrun(value);\n}", "if (value) {\n    stop(value);\n}"),
  );

  const running = execute();
  await waitForPreview(root);

  // One payload builder serves the ready handshake and the live config change,
  // so neither path can omit the identity of a preview that is already waiting.
  const init = initMessage(root, {} as any, false, false);
  assert.equal(init.previewPending, true);
  assert.equal(
    typeof init.previewSession,
    "number",
    "init carries the preview identity",
  );
  assert.equal(init.previewSession, previewSession);

  const none = initMessage(undefined, {} as any, false, false);
  assert.equal(none.previewPending, false);
  assert.equal(none.previewSession, undefined);

  await handler!({ type: "applyPreview", session: init.previewSession });
  await running;
});
