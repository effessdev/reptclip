// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import { outlineHash } from "../../core/moreContext/outline";
import type {
  OutlineProvider,
  OutlineSymbol,
} from "../../core/moreContext/types";

/**
 * `vscode.SymbolKind` is a numeric enum (File = 0 ... TypeParameter = 25).
 * Indexed here by value so the labels stay in one place and core never has to
 * import `vscode` for a string.
 */
const KIND_LABELS = [
  "file",
  "module",
  "namespace",
  "package",
  "class",
  "method",
  "property",
  "field",
  "constructor",
  "enum",
  "interface",
  "function",
  "variable",
  "constant",
  "string",
  "number",
  "boolean",
  "array",
  "object",
  "key",
  "null",
  "enum-member",
  "struct",
  "event",
  "operator",
  "type-parameter",
] as const;

/**
 * How long `outline` waits for a language server. A cold server (first file in
 * a large project, a Python environment still indexing) can take seconds, but
 * a block that waits that long looks broken; past this point the command
 * returns the file's text instead, which is always correct, just larger.
 *
 * Keep this no shorter than core's `DEFAULT_OUTLINE_TIMEOUT_MS` (the same 1500
 * today): the panel answers `undefined` first, and core classifies a slow
 * `undefined` as a dead server.
 */
export const DEFAULT_OUTLINE_TIMEOUT_MS = 1500;

/**
 * How deep the map follows nested symbols. Real code rarely goes past a class,
 * its methods and a nested type or two; a language server that reports a
 * pathological tree (or a cycle that survives the object graph) stops here
 * instead of blowing the stack.
 */
export const MAX_OUTLINE_DEPTH = 32;

/**
 * Kinds that legitimately own members a map should show: a class holds its
 * methods, an interface its properties, a namespace its declarations. Anything
 * else that contains a symbol — a function, a `const` holding an arrow, an
 * object literal — contains a *local*, and a local is never a `read-lines`
 * target of its own: it lives inside the range of the function around it.
 *
 * This matters because TypeScript reports every local in `documentSymbol`:
 * without the filter a 400-line file's map was 3 160 bytes of loop counters and
 * callbacks instead of 216 bytes of declarations.
 */
const MEMBER_CONTAINER_KINDS = new Set([
  "class",
  "interface",
  "enum",
  "struct",
  "namespace",
  "module",
  "package",
]);

/**
 * The panel's symbol source: the built-in LSP facade, no custom parser and no
 * per-language code. Anything it cannot answer — no server, an unsupported
 * language, an empty document, a server that throws or hangs — becomes
 * `undefined`, and the core falls back to the file's full text.
 */
export function createOutlineProvider(
  timeoutMs: number = DEFAULT_OUTLINE_TIMEOUT_MS,
): OutlineProvider {
  return async (absPath) => {
    const uri = vscode.Uri.file(absPath);
    let document: vscode.TextDocument | undefined;
    let found:
      | (vscode.DocumentSymbol | vscode.SymbolInformation)[]
      | undefined;
    try {
      found = await withTimeout(async () => {
        // Opening the document is what activates the file's language
        // extension; calling the command on a never-opened file races the
        // server's start-up and usually answers with nothing.
        document = await vscode.workspace.openTextDocument(uri);
        return vscode.commands.executeCommand<
          (vscode.DocumentSymbol | vscode.SymbolInformation)[]
        >("vscode.executeDocumentSymbolProvider", uri);
      }, timeoutMs);
    } catch {
      return undefined;
    }
    if (!found || found.length === 0 || !document) {
      return undefined;
    }
    const symbols: OutlineSymbol[] = [];
    let hash: string;
    try {
      // Flat results name their container but not its kind; collect the kinds
      // first so locals can be told apart from class members.
      const flatKinds = new Map<string, string>();
      for (const symbol of found) {
        if (
          symbol &&
          typeof symbol === "object" &&
          "location" in symbol &&
          typeof symbol.name === "string"
        ) {
          flatKinds.set(symbol.name.trim(), kindLabel(symbol.kind));
        }
      }
      collect(found, "", symbols, 0, "", flatKinds);
      // The map describes this text, not necessarily the bytes on disk: the
      // document may hold unsaved edits. The core compares this hash against
      // what `read-lines` later reads, so an unsaved buffer makes the map
      // stale instead of silently shifting its line numbers.
      hash = outlineHash(document.getText());
    } catch {
      return undefined;
    }
    return symbols.length > 0 ? { symbols, hash } : undefined;
  };
}

/**
 * The command returns a hierarchy (`DocumentSymbol`) from servers that support
 * it and a flat list (`SymbolInformation`) from those that do not; both are
 * documented shapes, so both are normalised into one qualified list. Children
 * of a function or method are dropped: they are locals, not map entries.
 */
function collect(
  symbols: (vscode.DocumentSymbol | vscode.SymbolInformation)[],
  parent: string,
  out: OutlineSymbol[],
  depth: number,
  parentKind: string,
  flatKinds: Map<string, string>,
): void {
  if (depth >= MAX_OUTLINE_DEPTH) {
    return;
  }
  for (const symbol of symbols) {
    if (!symbol || typeof symbol !== "object") {
      continue;
    }
    const name = typeof symbol.name === "string" ? symbol.name.trim() : "";
    if (!name) {
      continue;
    }
    const kind = kindLabel(symbol.kind);
    if ("location" in symbol) {
      // Flat results carry only the container's name, so its kind comes from
      // the flattened list itself. A known non-member container means a local;
      // an unknown one is kept, since a server may name a parent it did not
      // list.
      const container = symbol.containerName;
      const containerKind = container ? flatKinds.get(container) : undefined;
      if (containerKind !== undefined && !MEMBER_CONTAINER_KINDS.has(containerKind)) {
        continue;
      }
      out.push({
        kind,
        name: container ? `${container}.${name}` : name,
        // A malformed provider may omit the range; the first line is a
        // harmless answer and keeps the entry visible.
        line: (symbol.location?.range?.start?.line ?? 0) + 1,
      });
      continue;
    }
    if (parentKind !== "" && !MEMBER_CONTAINER_KINDS.has(parentKind)) {
      continue;
    }
    const qualified = parent ? `${parent}.${name}` : name;
    out.push({
      kind,
      name: qualified,
      line: (symbol.range?.start?.line ?? 0) + 1,
    });
    if (symbol.children && symbol.children.length > 0) {
      collect(symbol.children, qualified, out, depth + 1, kind, flatKinds);
    }
  }
}

function kindLabel(kind: unknown): string {
  // The enum lookup is by number only: `KIND_LABELS["constructor"]` would
  // otherwise resolve through Array.prototype and hand back a function.
  if (typeof kind !== "number" || !Number.isInteger(kind) || kind < 0) {
    return "symbol";
  }
  return KIND_LABELS[kind] ?? "symbol";
}

/**
 * Resolves with the promise's value, or `undefined` once `ms` elapses. The
 * timer is always cleared: a pending timer would keep the extension host's
 * event loop (and the test runner) alive for its full duration.
 */
async function withTimeout<T>(
  work: () => Thenable<T> | Promise<T>,
  ms: number,
): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race<T | undefined>([
      Promise.resolve(work()),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
