// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

// TODO: Remove the `parseWriteBlocks as parseDiffBlocks` alias and update all `parseDiffBlocks` calls, docstrings, and test names in this file to `parseWriteBlocks`.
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

const { parseWriteBlocks: parseDiffBlocks } =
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

test("parseDiffBlocks parses next-line to and delete operations", () => {
  assert.deepEqual(
    parseDiffBlocks(
      ["src/old.ts", "to", "src/new.ts", "src/remove.ts", "delete"].join("\n"),
    ),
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

test("parseDiffBlocks supports spaces and operator-like text in paths", () => {
  assert.deepEqual(
    parseDiffBlocks(
      [
        "src/my old file.ts",
        "to",
        "docs/my new file.ts",
        "src/a file ending in delete",
        "delete",
        "src/a to symbol.txt",
        "to",
        "dst/a to renamed.txt",
      ].join("\n"),
    ),
    [
      {
        file: "src/my old file.ts",
        destination: "docs/my new file.ts",
        search: "",
        replace: "",
        kind: "move",
      },
      {
        file: "src/a file ending in delete",
        search: "",
        replace: "",
        kind: "delete",
      },
      {
        file: "src/a to symbol.txt",
        destination: "dst/a to renamed.txt",
        search: "",
        replace: "",
        kind: "move",
      },
    ],
  );
});

test("parseDiffBlocks preserves leading and trailing whitespace in paths", () => {
  assert.deepEqual(
    parseDiffBlocks(
      [
        "  src/padded source.ts  ",
        "to",
        "\tdocs/padded destination.ts\t",
        "   src/delete me.ts   ",
        "delete",
        " ",
        "delete",
      ].join("\n"),
    ),
    [
      {
        file: "  src/padded source.ts  ",
        destination: "\tdocs/padded destination.ts\t",
        search: "",
        replace: "",
        kind: "move",
      },
      {
        file: "   src/delete me.ts   ",
        search: "",
        replace: "",
        kind: "delete",
      },
      {
        file: " ",
        search: "",
        replace: "",
        kind: "delete",
      },
    ],
  );
});

test("parseDiffBlocks rejects operator text with surrounding whitespace", () => {
  assert.deepEqual(
    parseDiffBlocks("src/old.ts\n to \nsrc/new.ts\nsrc/remove.ts\n delete "),
    [],
  );
});

test("parseDiffBlocks rejects same-line move and delete operations", () => {
  assert.deepEqual(
    parseDiffBlocks("src/old.ts to src/new.ts\nsrc/remove.ts delete"),
    [],
  );
});

test("parseDiffBlocks throws a clear error for truncated diff text", () => {
  const text = [
    "src/app.ts",
    "<<<<<<< SEARCH",
    "const value = 1;",
    "=======",
  ].join("\n");

  assert.throws(
    () => parseDiffBlocks(text),
    /Truncated write block: a SEARCH\/REPLACE block is not closed\./,
  );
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

test("parseDiffBlocks requires to and delete to be standalone lines", () => {
  assert.deepEqual(
    parseDiffBlocks(
      ["src/old.ts", "to src/new.ts", "src/remove.ts delete"].join("\n"),
    ),
    [],
  );
});

test("parseDiffBlocks preserves whitespace in Search/Replace file paths", () => {
  const text = [
    "  src/padded app.ts  ",
    "<<<<<<< SEARCH",
    "const value = 1;",
    "=======",
    "const value = 2;",
    ">>>>>>> REPLACE",
    "\tsrc/padded app.ts\t",
    "<<<<<<< SEARCH",
    "const value = 2;",
    "=======",
    "const value = 3;",
    ">>>>>>> REPLACE",
  ].join("\n");

  assert.deepEqual(parseDiffBlocks(text), [
    {
      file: "  src/padded app.ts  ",
      search: "const value = 1;",
      replace: "const value = 2;",
    },
    {
      file: "\tsrc/padded app.ts\t",
      search: "const value = 2;",
      replace: "const value = 3;",
    },
  ]);
});

test("parseDiffBlocks supports a whitespace-only Search/Replace path", () => {
  assert.deepEqual(
    parseDiffBlocks(
      [" ", "<<<<<<< SEARCH", "old", "=======", "new", ">>>>>>> REPLACE"].join(
        "\n",
      ),
    ),
    [{ file: " ", search: "old", replace: "new" }],
  );
});
