// SPDX-FileCopyrightText: 2026 Hanzla Baig (github.com/hanzlabaig-dev)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * MCP tools against a real project folder, with a minimal fake editor. These
 * pin the security promises: ignore rules, path checks, write permission,
 * approval and cancellation.
 */

import "../../testing/registerMd";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Module from "node:module";

const settings = new Map<string, unknown>();
const modalAnswers: Array<string | undefined> = [];
const warnings: string[] = [];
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
    async showInformationMessage() {},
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

async function project(values: Record<string, unknown> = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-mcp-"));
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
