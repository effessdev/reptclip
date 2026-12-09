// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Module from "node:module";

/**
 * Gitignore-aware file collection and the embedding guard.
 * Split out of core-behavior.test.ts; the test bodies are unchanged.
 */

const originalLoad = (Module as any)._load;

const fakeVscode = {
  Uri: {
    file: (absPath: string) => ({
      fsPath: absPath,
      path: absPath,
      toString: () => absPath,
    }),
  },
  Position: class {
    line: number;
    character: number;

    constructor(line: number, character: number) {
      this.line = line;
      this.character = character;
    }
  },
  Range: class {
    start: { line: number; character: number };
    end: { line: number; character: number };

    constructor(
      startLine: number,
      startCharacter: number,
      endLine: number,
      endCharacter: number,
    ) {
      this.start = { line: startLine, character: startCharacter };
      this.end = { line: endLine, character: endCharacter };
    }
  },
  WorkspaceEdit: class {
    operations: any[];

    constructor() {
      this.operations = [];
    }

    deleteFile(uri: { fsPath: string }) {
      this.operations.push(["deleteFile", uri]);
    }

    createFile(uri: { fsPath: string }) {
      this.operations.push(["createFile", uri]);
    }

    insert(uri: { fsPath: string }, position: any, text: string) {
      this.operations.push(["insert", uri, position, text]);
    }

    replace(uri: { fsPath: string }, range: any, text: string) {
      this.operations.push(["replace", uri, text]);
    }
  },
  workspace: {
    async applyEdit(edit: { operations: any[] }) {
      for (const operation of edit.operations) {
        const [kind, uri, ...rest] = operation;
        const filePath = uri.fsPath;

        if (kind === "createFile") {
          await fs.writeFile(filePath, "", "utf8");
          continue;
        }

        if (kind === "deleteFile") {
          await fs.rm(filePath, { force: true });
          continue;
        }

        if (kind === "insert") {
          const [, , , text] = operation;
          const existing = await fs.readFile(filePath, "utf8").catch(() => "");
          await fs.writeFile(filePath, existing + text, "utf8");
          continue;
        }

        if (kind === "replace") {
          const [, , text] = operation;
          await fs.writeFile(filePath, text, "utf8");
        }
      }
      return true;
    },
    async openTextDocument(uri: { fsPath: string }) {
      const content = await fs.readFile(uri.fsPath, "utf8").catch(() => "");
      return {
        uri,
        lineCount: content.split(/\r?\n/).length,
        save: async () => undefined,
      };
    },
  },
  window: {
    async showTextDocument() {
      return undefined;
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

const { collectNonIgnoredFiles, createEmbeddingGuard } =
  require("./index") as typeof import("./index");

test("collectNonIgnoredFiles skips files ignored by nested .gitignore entries", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-ignore-"));
  const nestedDir = path.join(rootDir, "nested");
  await fs.mkdir(nestedDir, { recursive: true });

  await fs.writeFile(
    path.join(rootDir, ".gitignore"),
    "ignored-root.txt\n",
    "utf8",
  );
  await fs.writeFile(path.join(rootDir, "kept.txt"), "root\n", "utf8");
  await fs.writeFile(path.join(rootDir, "ignored-root.txt"), "skip\n", "utf8");
  await fs.writeFile(
    path.join(nestedDir, ".gitignore"),
    "skip-me.txt\n",
    "utf8",
  );
  await fs.writeFile(path.join(nestedDir, "kept-inner.txt"), "inner\n", "utf8");
  await fs.writeFile(path.join(nestedDir, "skip-me.txt"), "skip\n", "utf8");

  const files = await collectNonIgnoredFiles(rootDir);

  assert.deepEqual(files, [
    ".gitignore",
    "kept.txt",
    "nested/.gitignore",
    "nested/kept-inner.txt",
  ]);
});

test("createEmbeddingGuard rejects absolute paths and paths escaping the project root", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-guard-"));
  const guard = createEmbeddingGuard(rootDir);

  const absolute = await guard(path.join(rootDir, "safe.txt"));
  assert.deepEqual(absolute, {
    ok: false,
    reason: "absolute path; must be relative to the project root",
  });

  const escaping = await guard("../outside.txt");
  assert.deepEqual(escaping, {
    ok: false,
    reason: "resolves outside the project root",
  });
});

test("createEmbeddingGuard rejects .git paths even when they are otherwise valid-looking", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-git-"));
  const guard = createEmbeddingGuard(rootDir);

  const verdict = await guard(".git/config");

  assert.deepEqual(verdict, {
    ok: false,
    reason: "inside .git, which is never embedded",
  });
});
