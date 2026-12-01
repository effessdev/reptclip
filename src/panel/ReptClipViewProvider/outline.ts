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
      collect(found, "", symbols);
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
 * documented shapes, so both are normalised into one qualified list.
 */
function collect(
  symbols: (vscode.DocumentSymbol | vscode.SymbolInformation)[],
  parent: string,
  out: OutlineSymbol[],
  depth: number = 0,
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
    if ("location" in symbol) {
      out.push({
        kind: kindLabel(symbol.kind),
        name: symbol.containerName ? `${symbol.containerName}.${name}` : name,
        // A malformed provider may omit the range; the first line is a
        // harmless answer and keeps the entry visible.
        line: (symbol.location?.range?.start?.line ?? 0) + 1,
      });
      continue;
    }
    const qualified = parent ? `${parent}.${name}` : name;
    out.push({
      kind: kindLabel(symbol.kind),
      name: qualified,
      line: (symbol.range?.start?.line ?? 0) + 1,
    });
    if (symbol.children && symbol.children.length > 0) {
      collect(symbol.children, qualified, out, depth + 1);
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
