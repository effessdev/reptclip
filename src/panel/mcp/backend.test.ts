// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * MCP tools against a real project folder, with a minimal fake editor. These
 * pin the security promises: ignore rules, path checks, write permission,
 * approval and cancellation.
 */

import "../../testing/registerMd";
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Module from "node:module";

const settings = new Map<string, unknown>();
const modalAnswers: Array<string | undefined> = [];
const warnings: string[] = [];
const infos: string[] = [];
let tabs: any[] = [];
let tabListeners: Array<() => void> = [];

const fakeVscode: any = {
  version: "1.99.0",
  Uri: {
    file: (fsPath: string) => ({ fsPath }),
    from: (parts: any) => ({
      ...parts,
      toString: () => `${parts.scheme}://${parts.authority}${parts.path}`,
    }),
  },
  Position: class {},
  Range: class {},
  StatusBarAlignment: { Left: 1 },
  WorkspaceEdit: class {
    operations: any[] = [];
    createFile(uri: any) {
      this.operations.push(["create", uri]);
    }
    deleteFile(uri: any) {
      this.operations.push(["delete", uri]);
    }
    insert(uri: any, _position: unknown, text: string) {
      this.operations.push(["write", uri, text]);
    }
    replace(uri: any, _range: unknown, text: string) {
      this.operations.push(["write", uri, text]);
    }
  },
  workspace: {
    textDocuments: [],
    getConfiguration: () => ({
      get: (key: string, fallback: unknown) =>
        settings.has(key) ? settings.get(key) : fallback,
      inspect: () => undefined,
    }),
    onDidCloseTextDocument: () => ({ dispose() {} }),
    onDidOpenTextDocument: () => ({ dispose() {} }),
    registerTextDocumentContentProvider: () => ({ dispose() {} }),
    registerFileSystemProvider: () => ({ dispose() {} }),
    async applyEdit(edit: { operations: any[] }) {
      for (const [kind, uri, text] of edit.operations) {
        if (kind === "delete") {
          await fs.rm(uri.fsPath, { force: true });
        } else {
          await fs.mkdir(path.dirname(uri.fsPath), { recursive: true });
          await fs.writeFile(uri.fsPath, text ?? "", "utf8");
        }
      }
      return true;
    },
    async openTextDocument(uri: { fsPath: string }) {
      const content = await fs.readFile(uri.fsPath, "utf8").catch(() => "");
      return {
        uri,
        lineCount: content.split("\n").length,
        getText: () => content,
        version: 1,
        save: async () => true,
      };
    },
  },
  commands: {
    registerCommand: () => ({ dispose() {} }),
    async executeCommand(command: string, ...args: any[]) {
      if (command === "vscode.changes") {
        tabs.push({
          label: args[0],
          input: {
            textDiffs: args[1].map(([, original, modified]: any[]) => ({
              original,
              modified,
            })),
          },
        });
      }
      return undefined;
    },
  },
  EventEmitter: class {
    listeners: Array<(e: unknown) => void> = [];
    event = (listener: (e: unknown) => void) => {
      this.listeners.push(listener);
      return { dispose() {} };
    };
    fire(e: unknown) {
      this.listeners.forEach((listener) => listener(e));
    }
  },
  FileSystemError: {
    FileNotFound: () => new Error("FileNotFound"),
    NoPermissions: () => new Error("NoPermissions"),
  },
  FilePermission: { Readonly: 1 },
  FileType: { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 },
  window: {
    get tabGroups() {
      return {
        all: [{ tabs }],
        onDidChangeTabs(listener: () => void) {
          tabListeners.push(listener);
          return { dispose() {} };
        },
        close(closing: any[]) {
          tabs = tabs.filter((tab) => !closing.includes(tab));
          tabListeners.forEach((listener) => listener());
          return Promise.resolve(true);
        },
      };
    },
    createStatusBarItem: () => ({ show() {}, dispose() {} }),
    async showWarningMessage(message: string) {
      warnings.push(message);
      return modalAnswers.shift();
    },
    async showTextDocument() {},
    async showInformationMessage(message: string) {
      infos.push(message);
    },
  },
};

const originalLoad = (Module as any)._load;
(Module as any)._load = function (request: string, ...rest: unknown[]) {
  return request === "vscode"
    ? fakeVscode
    : originalLoad.call(this, request, ...rest);
};
test.after(() => {
  (Module as any)._load = originalLoad;
});

const { createBackend } = require("./backend") as typeof import("./backend");
const { toReadCommand } =
  require("../../core/mcp/tools") as typeof import("../../core/mcp/tools");
const { CheckpointHistory } =
  require("../ReptClipViewProvider/history") as typeof import("../ReptClipViewProvider/history");
const preview =
  require("../ReptClipViewProvider/preview") as typeof import("../ReptClipViewProvider/preview");

const never = () => new AbortController().signal;
const edit = (file: string, search: string, replace: string) =>
  `${file}\n<<<<<<< SEARCH\n${search}\n=======\n${replace}\n>>>>>>> REPLACE\n`;

const tempRoots: string[] = [];
after(async () => {
  await Promise.all(
    tempRoots.map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

async function project(values: Record<string, unknown> = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-mcp-"));
  tempRoots.push(root);
  await fs.writeFile(path.join(root, ".gitignore"), ".env\n");
  await fs.writeFile(path.join(root, ".env"), "KEY=hidden-value\n");
  await fs.writeFile(path.join(root, "a.txt"), "one\ntwo\n");
  settings.clear();
  settings.set("storeProjectState", false);
  for (const [key, value] of Object.entries(values)) {
    settings.set(key, value);
  }
  modalAnswers.length = 0;
  warnings.length = 0;
  infos.length = 0;
  tabs = [];
  const history = new CheckpointHistory();
  let running = 0;
  const backend = createBackend(root, {
    history,
    writeStarted: () => (running += 1),
    writeFinished: () => (running -= 1),
  });
  const read = (name: string, args: Record<string, unknown>) =>
    backend.read(toReadCommand(name, args), never());
  const content = () => fs.readFile(path.join(root, "a.txt"), "utf8");
  return { root, backend, history, read, content, running: () => running };
}

async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !condition(); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.ok(condition(), "condition never became true");
}

test("reads work, ignored files and outside paths do not", async () => {
  const { backend, read } = await project();
  assert.match(await read("read_file", { path: "a.txt" }), /one\ntwo/);
  assert.match(await read("search", { pattern: "tw." }), /a\.txt/);
  assert.doesNotMatch(
    await read("search", { pattern: "hidden-value" }),
    /KEY=/,
  );
  assert.doesNotMatch(await read("list_files", { recursive: true }), /\.env\b/);
  assert.doesNotMatch(await backend.projectOverview(never()), /hidden-value/);
  await assert.rejects(read("read_file", { path: ".env" }), /ignored/);
  await assert.rejects(read("read_file", { path: "../x" }), /outside/);
  await assert.rejects(read("read_file", { path: "/etc/passwd" }), /absolute/);
  await assert.rejects(
    read("search", { pattern: "a", path: ".env" }),
    /ignored/,
  );
});

test("a secret is not sent unless the user allows it", async () => {
  const { root, read } = await project();
  const secret = `AKIA${"ABCDEFGHIJKLMNOP"}`;
  await fs.writeFile(path.join(root, "k.txt"), `aws = ${secret}\n`);
  await assert.rejects(read("read_file", { path: "k.txt" }), /secret/);
  modalAnswers.push("Send anyway");
  assert.match(await read("read_file", { path: "k.txt" }), new RegExp(secret));
});

test("writes are refused while turned off", async () => {
  const { backend, content } = await project();
  assert.equal(backend.writesEnabled(), false);
  await assert.rejects(
    backend.applyChanges(edit("a.txt", "one", "ONE"), never()),
    /turned off/,
  );
  assert.equal(await content(), "one\ntwo\n");
});

test("an approved write lands, is undoable and is not repeated", async () => {
  const { root, backend, history, content, running } = await project({
    "mcp.allowWrites": true,
    previewBeforeApply: "never",
  });
  const change = `block-type: write\n${edit("a.txt", "one", "one!")}`;
  const applying = backend.applyChanges(change, never());
  // Approval is required by default, even with previews set to "never".
  await until(() => preview.hasPendingPreview(root));
  await assert.rejects(backend.applyChanges(change, never()), /Busy/);
  assert.equal(await content(), "one\ntwo\n");
  preview.approvePendingPreview(root);
  assert.match(await applying, /1 modified/);
  assert.equal(await content(), "one!\ntwo\n");
  assert.equal(history.canUndo(root), true);
  assert.equal(running(), 0);

  assert.match(await backend.applyChanges(change, never()), /already applied/);
  assert.equal(await content(), "one!\ntwo\n");
});

test("a client that gives up cancels the pending write", async () => {
  const { root, backend, content } = await project({ "mcp.allowWrites": true });
  const controller = new AbortController();
  const applying = backend.applyChanges(
    edit("a.txt", "one", "ONE"),
    controller.signal,
  );
  await until(() => preview.hasPendingPreview(root));
  controller.abort();
  await assert.rejects(applying, /Cancelled/);
  assert.equal(preview.hasPendingPreview(root), false);
  assert.equal(await content(), "one\ntwo\n");
});

test("without approval, deletes still ask and auto-run files are refused", async () => {
  const { backend, content } = await project({
    "mcp.allowWrites": true,
    "mcp.requireApproval": false,
    previewBeforeApply: "never",
    confirmDestructiveOperations: true,
  });
  await assert.rejects(
    backend.applyChanges(edit(".vscode/tasks.json", "", "{}"), never()),
    /run commands/,
  );
  await assert.rejects(
    backend.applyChanges("a.txt\ndelete\n", never()),
    /Cancelled/,
  );
  assert.equal(await content(), "one\ntwo\n");
  await assert.rejects(
    backend.applyChanges(edit(".env", "", "x"), never()),
    /ignored|gitignore/i,
  );
});

test("a failed edit tells the model to re-read, not to rewrite the file", async () => {
  const { backend, content } = await project({ "mcp.allowWrites": true });
  const missing = `block-type: write\n${edit("a.txt", "not there", "x")}`;
  await assert.rejects(
    backend.applyChanges(missing, never()),
    /No match found[\s\S]*read_file[\s\S]*Do not rewrite/,
  );
  const create = `block-type: write\n${edit("a.txt", "", "all new")}`;
  await assert.rejects(
    backend.applyChanges(create, never()),
    /already exists[\s\S]*short SEARCH/,
  );
  assert.equal(await content(), "one\ntwo\n");
});

test("replacing a whole file is called out before approval", async () => {
  const { root, backend, content } = await project({
    "mcp.allowWrites": true,
  });
  const rewrite = `block-type: write\na.txt\nclear\n\n${edit("a.txt", "", "fresh")}`;
  const applying = backend.applyChanges(rewrite, never());
  await until(() => preview.hasPendingPreview(root));
  assert.match(infos.join("\n"), /REPLACE THE WHOLE FILE: a\.txt/);
  preview.approvePendingPreview(root);
  await applying;
  assert.equal(await content(), "fresh");

  const small = `block-type: write\n${edit("a.txt", "fresh", "fresher")}`;
  infos.length = 0;
  const editing = backend.applyChanges(small, never());
  await until(() => preview.hasPendingPreview(root));
  assert.doesNotMatch(infos.join("\n"), /WHOLE FILE/);
  preview.approvePendingPreview(root);
  await editing;
});

test("a rewrite through ./ is still called out", async () => {
  const { root, backend } = await project({ "mcp.allowWrites": true });
  const rewrite = `block-type: write\na.txt\nclear\n\n${edit("./a.txt", "", "fresh")}`;
  const applying = backend.applyChanges(rewrite, never());
  await until(() => preview.hasPendingPreview(root));
  assert.match(infos.join("\n"), /REPLACE THE WHOLE FILE/);
  preview.approvePendingPreview(root);
  await applying;
});

test("a header with a broken body is reported, not treated as a bare diff", async () => {
  const { backend, content } = await project({ "mcp.allowWrites": true });
  const twoBlocks = `block-type: write\n${edit("a.txt", "one", "1")}\nblock-type: write\n${edit("a.txt", "two", "2")}`;
  await assert.rejects(backend.applyChanges(twoBlocks, never()));
  assert.equal(await content(), "one\ntwo\n");
});

test("project_overview carries the project's own instructions", async () => {
  const { root, backend } = await project();
  await fs.writeFile(path.join(root, "REPTCLIP.md"), "Always use tabs here.");
  const text = await backend.projectOverview(never());
  assert.match(text, /Always use tabs here/);
  assert.match(text, /connected over MCP/);
});
