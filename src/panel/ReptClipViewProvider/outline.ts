// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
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
    let versionBefore: number | undefined;
    let found: (vscode.DocumentSymbol | vscode.SymbolInformation)[] | undefined;
    try {
      found = await withTimeout(async () => {
        // Opening the document is what activates the file's language
        // extension; calling the command on a never-opened file races the
        // server's start-up and usually answers with nothing.
        document = await vscode.workspace.openTextDocument(uri);
        versionBefore = document.version;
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
    // The symbols describe the document as it was when the request left. If
    // the buffer changed while the server was answering, the answer is already
    // obsolete; hashing the newer text would pair old line numbers with a new
    // fingerprint and the stale note would never fire. Fall back instead.
    if (versionBefore === undefined || document.version !== versionBefore) {
      return undefined;
    }
    const symbols: OutlineSymbol[] = [];
    let hash: string;
    try {
      // Flat symbols name their container instead of nesting under it, so the
      // container's kind has to come from the roots themselves.
      const containerKinds = new Map<string, string>();
      for (const symbol of found) {
        if (
          symbol &&
          typeof symbol === "object" &&
          typeof symbol.name === "string"
        ) {
          containerKinds.set(symbol.name.trim(), kindLabel(symbol.kind));
        }
      }
      collect(found, "", symbols, 0, "", containerKinds);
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
 * The editor does not hand back either documented shape cleanly:
 * `executeDocumentSymbolProvider` returns `MergedInfo`, an object that carries
 * `location` *and* `range`/`children` at the same time (see
 * `extHostApiCommands.ts`, unchanged since 2018). So nothing here branches on a
 * mode: a symbol is placed by the fields it actually has, and the union it was
 * typed as is irrelevant.
 *
 * Children of a function or method are dropped: they are locals, not map
 * entries. A flat symbol names its container instead of nesting under it, so
 * the container's kind comes from the flattened roots.
 */
function collect(
  symbols: (vscode.DocumentSymbol | vscode.SymbolInformation)[],
  parent: string,
  out: OutlineSymbol[],
  depth: number,
  parentKind: string,
  containerKinds: Map<string, string>,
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
    // `MergedInfo` has the fields of both interfaces at once; the union the
    // parameter is typed as does not describe it.
    const merged = symbol as vscode.DocumentSymbol &
      Partial<vscode.SymbolInformation>;
    const container =
      typeof merged.containerName === "string"
        ? merged.containerName.trim()
        : "";
    const containerKind = container ? containerKinds.get(container) : undefined;
    // A known non-member container owns locals: `runGrep.startTime`,
    // `formatted.result`, a callback inside a call.
    if (
      containerKind !== undefined &&
      !MEMBER_CONTAINER_KINDS.has(containerKind)
    ) {
      continue;
    }
    // Markdown headings nest under headings and both report
    // `SymbolKind.String` — a kind never meant to signal containment, so it
    // is not in MEMBER_CONTAINER_KINDS, but a heading under a heading is a
    // structural container, not a local. This check is deliberately narrow
    // to "string under string": a function nested under a function (locals)
    // must keep being dropped below.
    if (
      parentKind !== "" &&
      !MEMBER_CONTAINER_KINDS.has(parentKind) &&
      !(kind === "string" && parentKind === "string")
    ) {
      continue;
    }

    const qualified = parent
      ? `${parent}.${name}`
      : container
        ? `${container}.${name}`
        : name;
    const range = merged.range ?? merged.location?.range;
    out.push({
      kind,
      name: qualified,
      // A malformed provider may omit both ranges; the first line is a
      // harmless answer and keeps the entry visible.
      line: (range?.start?.line ?? 0) + 1,
    });

    const children = Array.isArray(merged.children) ? merged.children : [];
    if (children.length > 0) {
      collect(children, qualified, out, depth + 1, kind, containerKinds);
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
