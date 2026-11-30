// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import Module from "node:module";

/**
 * parseDiffBlocks: valid blocks, move and delete operations, and error cases.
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

const { parseDiffBlocks } =
  require("./index") as typeof import("./index");

test("parseDiffBlocks parses a valid fenced Search/Replace block", () => {
  const text = [
    "```diff",
    "src/app.ts",
    "<<<<<<< SEARCH",
    "const value = 1;",
    "=======",
    "const value = 2;",
    ">>>>>>> REPLACE",
    "```",
  ].join("\n");

  assert.deepEqual(parseDiffBlocks(text), [
    {
      file: "src/app.ts",
      search: "const value = 1;",
      replace: "const value = 2;",
    },
  ]);
});

test("parseDiffBlocks parses move and delete operations", () => {
  assert.deepEqual(
    parseDiffBlocks("src/old.ts -> src/new.ts\nsrc/remove.ts delete"),
    [
      {
        file: "src/old.ts",
        destination: "src/new.ts",
        search: "",
        replace: "",
        kind: "move",
      },
      {
        file: "src/remove.ts",
        search: "",
        replace: "",
        kind: "delete",
      },
    ],
  );
});

test("parseDiffBlocks throws a clear error for truncated diff text", () => {
  const text = [
    "src/app.ts",
    "<<<<<<< SEARCH",
    "const value = 1;",
    "=======",
  ].join("\n");

  assert.throws(() => parseDiffBlocks(text), /Truncated diff/);
});

test("parseDiffBlocks rejects a SEARCH block with no file path before it", () => {
  const text = [
    "<<<<<<< SEARCH",
    "const value = 1;",
    "=======",
    "const value = 2;",
    ">>>>>>> REPLACE",
  ].join("\n");

  assert.throws(
    () => parseDiffBlocks(text),
    /Found a SEARCH\/REPLACE block with no file path before it\./,
  );
});
