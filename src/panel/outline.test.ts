// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";

/**
 * The panel's outline provider is a thin adapter over one built-in command, so
 * what matters here is what it does with the shapes that command can return,
 * and what it does when the language server is absent, broken, or slow.
 */

type SymbolResult =
  | {
      name: string;
      kind: number;
      range: { start: { line: number } };
      children?: unknown[];
    }
  | {
      name: string;
      kind: number;
      containerName?: string;
      location: { uri: unknown; range: { start: { line: number } } };
    };

let symbols: SymbolResult[] | undefined = undefined;
/** What the opened document holds; the provider hashes this, not the disk. */
let documentText = "const x = 1;\n";
/** Bumped when the buffer changes, like `TextDocument.version`. */
let documentVersion = 1;
/** Simulates the user typing while the language server is answering. */
let editDuringRequest = false;
let openError: Error | undefined;
let commandError: Error | undefined;
let hangForever = false;
const calls: string[] = [];

const originalLoad = (Module as any)._load;
const fakeVscode = {
  Uri: {
    file: (fsPath: string) => ({ fsPath }),
  },
  workspace: {
    async openTextDocument(uri: { fsPath: string }) {
      calls.push(`open:${uri.fsPath}`);
      if (openError) {
        throw openError;
      }
      return {
        uri,
        getText: () => documentText,
        // A getter, like the real TextDocument: it changes under the provider's
        // feet when the buffer is edited.
        get version() {
          return documentVersion;
        },
      };
    },
  },
  commands: {
    async executeCommand(command: string, uri: { fsPath: string }) {
      calls.push(`command:${command}:${uri.fsPath}`);
      if (commandError) {
        throw commandError;
      }
      if (hangForever) {
        return new Promise(() => undefined);
      }
      if (editDuringRequest) {
        documentText += "// typed while the server was answering\n";
        documentVersion += 1;
      }
      return symbols;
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

const { createOutlineProvider, MAX_OUTLINE_DEPTH } =
  require("./ReptClipViewProvider/outline") as typeof import("./ReptClipViewProvider/outline");
const { outlineHash } =
  require("../core/moreContext/outline") as typeof import("../core/moreContext/outline");

function reset(): void {
  symbols = undefined;
  openError = undefined;
  commandError = undefined;
  hangForever = false;
  editDuringRequest = false;
  documentText = "const x = 1;\n";
  documentVersion = 1;
  calls.length = 0;
}

test("nested document symbols become qualified, one-based entries", async () => {
  reset();
  symbols = [
    {
      name: "Grepper",
      kind: 4, // class
      range: { start: { line: 9 } },
      children: [
        {
          name: "run",
          kind: 5, // method
          range: { start: { line: 14 } },
          children: [
            { name: "batch", kind: 12, range: { start: { line: 16 } } }, // variable
          ],
        },
      ],
    },
    { name: "helper", kind: 11, range: { start: { line: 40 } } }, // function
  ];

  const result = await createOutlineProvider()("src/a.ts");

  assert.deepEqual(result?.symbols, [
    { kind: "class", name: "Grepper", line: 10 },
    { kind: "method", name: "Grepper.run", line: 15 },
    // `batch` is a local inside `run`: not a map entry.
    { kind: "function", name: "helper", line: 41 },
  ]);
});

test("markdown headings nest under headings, not dropped as locals", async () => {
  reset();
  symbols = [
    {
      name: "Title",
      kind: 14, // string (markdown heading)
      range: { start: { line: 0 } },
      children: [
        {
          name: "Section",
          kind: 14, // string
          range: { start: { line: 2 } },
          children: [
            { name: "Subsection", kind: 14, range: { start: { line: 4 } } }, // string
          ],
        },
      ],
    },
  ];

  const result = await createOutlineProvider()("src/a.md");

  assert.deepEqual(result?.symbols, [
    { kind: "string", name: "Title", line: 1 },
    { kind: "string", name: "Title.Section", line: 3 },
    { kind: "string", name: "Title.Section.Subsection", line: 5 },
  ]);
});

test("locals inside a function are not map entries", async () => {
  reset();
  symbols = [
    {
      name: "runGrep",
      kind: 11, // function
      range: { start: { line: 240 } },
      children: [
        { name: "startTime", kind: 12, range: { start: { line: 295 } } },
        {
          name: "askToContinue",
          kind: 11,
          range: { start: { line: 300 } },
          children: [
            { name: "proceed", kind: 12, range: { start: { line: 304 } } },
          ],
        },
      ],
    },
    {
      name: "Options",
      kind: 10,
      range: { start: { line: 207 } },
      children: [{ name: "timeout", kind: 6, range: { start: { line: 213 } } }],
    },
  ];

  const result = await createOutlineProvider()("src/a.ts");

  assert.deepEqual(result?.symbols, [
    { kind: "function", name: "runGrep", line: 241 },
    { kind: "interface", name: "Options", line: 208 },
    { kind: "property", name: "Options.timeout", line: 214 },
  ]);
});

test("flat symbol information is folded through its container name", async () => {
  reset();
  symbols = [
    {
      name: "run",
      kind: 5,
      containerName: "Grepper",
      location: { uri: {}, range: { start: { line: 2 } } },
    },
    {
      name: "loose",
      kind: 11,
      location: { uri: {}, range: { start: { line: 7 } } },
    },
  ];

  const result = await createOutlineProvider()("src/a.py");

  assert.deepEqual(result?.symbols, [
    { kind: "method", name: "Grepper.run", line: 3 },
    { kind: "function", name: "loose", line: 8 },
  ]);
});

test("flat locals are dropped through their container's kind", async () => {
  reset();
  symbols = [
    {
      name: "run",
      kind: 11,
      location: { uri: {}, range: { start: { line: 0 } } },
    },
    // A local inside `run`; the flat shape names the container, and `run` is
    // in this same list as a function.
    {
      name: "counter",
      kind: 12,
      containerName: "run",
      location: { uri: {}, range: { start: { line: 3 } } },
    },
    {
      name: "Grepper",
      kind: 4,
      location: { uri: {}, range: { start: { line: 20 } } },
    },
    {
      name: "name",
      kind: 6,
      containerName: "Grepper",
      location: { uri: {}, range: { start: { line: 21 } } },
    },
  ];

  const result = await createOutlineProvider()("src/a.ts");

  assert.deepEqual(result?.symbols, [
    { kind: "function", name: "run", line: 1 },
    { kind: "class", name: "Grepper", line: 21 },
    { kind: "property", name: "Grepper.name", line: 22 },
  ]);
});

test("an unknown kind number and an unnamed symbol do not break the map", async () => {
  reset();
  symbols = [
    { name: "mystery", kind: 999, range: { start: { line: 0 } } },
    { name: "   ", kind: 11, range: { start: { line: 1 } } },
  ];

  const result = await createOutlineProvider()("src/a.txt");

  assert.deepEqual(result?.symbols, [
    { kind: "symbol", name: "mystery", line: 1 },
  ]);
});

test("no symbols at all means no map", async () => {
  reset();
  symbols = [];

  assert.equal(await createOutlineProvider()("src/a.txt"), undefined);
});

test("the document is opened before the provider is asked", async () => {
  reset();
  symbols = [{ name: "a", kind: 11, range: { start: { line: 0 } } }];

  await createOutlineProvider()("src/a.ts");

  assert.deepEqual(calls, [
    "open:src/a.ts",
    "command:vscode.executeDocumentSymbolProvider:src/a.ts",
  ]);
});

test("a failing language server is a missing map", async () => {
  reset();
  commandError = new Error("server crashed");
  assert.equal(await createOutlineProvider()("src/a.ts"), undefined);

  reset();
  openError = new Error("cannot open");
  assert.equal(await createOutlineProvider()("src/a.ts"), undefined);
});

test("a server that never answers is given up on, not waited on forever", async () => {
  reset();
  hangForever = true;

  const started = Date.now();
  const result = await createOutlineProvider(25)("src/a.ts");
  const elapsed = Date.now() - started;

  assert.equal(result, undefined);
  assert.ok(elapsed < 1000, `returned after ${elapsed} ms`);
});

test("a pathological nesting depth stops at the cap instead of the stack", async () => {
  reset();
  assert.ok(
    MAX_OUTLINE_DEPTH <= 64,
    `the cap is a policy bound, not a suggestion: ${MAX_OUTLINE_DEPTH}`,
  );
  let node: any = {
    name: "leaf",
    kind: 11,
    range: { start: { line: 0 } },
    children: [],
  };
  for (let i = 0; i < 5000; i += 1) {
    node = {
      name: `n${i}`,
      kind: 4,
      range: { start: { line: i } },
      children: [node],
    };
  }
  symbols = [node];

  const result = await createOutlineProvider()("src/a.ts");

  assert.ok(result, "a deep tree still yields a map");
  assert.equal(result.symbols.length, MAX_OUTLINE_DEPTH);
});

test("the editor's merged shape is walked, not mistaken for a flat symbol", async () => {
  reset();
  const at = (line: number) => ({
    start: { line, character: 0 },
    end: { line: line + 1, character: 0 },
  });
  // This is what `vscode.executeDocumentSymbolProvider` really returns: one
  // object with `location`, `range` and `children` at the same time
  // (`MergedInfo` in extHostApiCommands.ts). The test mocks in this file used
  // to model the two shapes as disjoint, which is why the earlier version
  // passed while production saw only top-level symbols.
  symbols = [
    {
      name: "Grepper",
      kind: 4,
      detail: "",
      location: { uri: {}, range: at(9) },
      range: at(9),
      selectionRange: at(9),
      children: [
        {
          name: "run",
          kind: 5,
          detail: "",
          location: { uri: {}, range: at(14) },
          range: at(14),
          selectionRange: at(14),
          children: [],
        },
      ],
    },
  ] as never;

  const result = await createOutlineProvider()("src/a.ts");

  assert.deepEqual(result?.symbols, [
    { kind: "class", name: "Grepper", line: 10 },
    { kind: "method", name: "Grepper.run", line: 15 },
  ]);
});

test("a buffer edited while the server answered is not mapped", async () => {
  reset();
  editDuringRequest = true;
  symbols = [{ name: "x", kind: 12, range: { start: { line: 0 } } }];

  assert.equal(await createOutlineProvider()("src/a.ts"), undefined);
});

test("the hash covers the document text, not the file on disk", async () => {
  reset();
  // An unsaved buffer: the map's lines describe this, while read-lines will
  // read the file. The core needs this hash to notice the difference.
  documentText = "const a = 1;\nconst b = 2;\n";
  symbols = [{ name: "b", kind: 12, range: { start: { line: 1 } } }];

  const result = await createOutlineProvider()("src/a.ts");

  assert.equal(result?.hash, outlineHash(documentText));
});

test("a non-numeric kind cannot resolve through Array.prototype", async () => {
  reset();
  // `KIND_LABELS["constructor"]` is the array constructor, not a label.
  symbols = [
    {
      name: "x",
      kind: "constructor" as unknown as number,
      range: { start: { line: 0 } },
    },
  ];

  const result = await createOutlineProvider()("src/a.ts");

  assert.deepEqual(result?.symbols, [{ kind: "symbol", name: "x", line: 1 }]);
});

test("a cyclic symbol tree stops at the depth cap instead of crashing", async () => {
  reset();
  const child: any = {
    name: "loop",
    kind: 4,
    range: { start: { line: 1 } },
    children: [],
  };
  child.children.push(child);
  symbols = [child];

  const result = await createOutlineProvider()("src/a.ts");

  assert.ok(result, "the map survives a cycle");
  assert.equal(result.symbols.length, MAX_OUTLINE_DEPTH);
});
