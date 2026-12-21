// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as path from "node:path";
import vm from "node:vm";

/**
 * Smoke test for `webview-ui/main.js`, the half of the panel that unit tests
 * cannot reach: it runs in the webview sandbox, talks to the host only through
 * `acquireVsCodeApi().postMessage`, and listens on `window` messages. The test
 * boots the real file in a VM with a minimal DOM and drives both directions of
 * that bridge, so a renamed element, a changed message field, or a button
 * wired to the wrong handler fails here instead of in a user's editor.
 */

type Handler = (event: any) => void;

function makeElement(id: string) {
  const classes = new Set<string>();
  const handlers = new Map<string, Handler[]>();
  const children = new Map<string, any>();
  const attributes = new Map<string, string>();
  const style: Record<string, string> = {};
  return {
    id,
    value: "",
    checked: false,
    disabled: false,
    hidden: false,
    textContent: "",
    innerHTML: "",
    scrollHeight: 40,
    offsetHeight: 40,
    clientWidth: 320,
    style,
    dataset: {} as Record<string, string>,
    classList: {
      add: (name: string) => classes.add(name),
      remove: (name: string) => classes.delete(name),
      contains: (name: string) => classes.has(name),
      toggle: (name: string, force?: boolean) => {
        const on = force ?? !classes.has(name);
        if (on) classes.add(name);
        else classes.delete(name);
        return on;
      },
    },
    addEventListener(type: string, fn: Handler) {
      const list = handlers.get(type) ?? [];
      list.push(fn);
      handlers.set(type, list);
    },
    removeEventListener() {},
    setAttribute(name: string, value: string) {
      attributes.set(name, value);
    },
    getAttribute(name: string) {
      return attributes.get(name) ?? null;
    },
    dispatch(type: string, event: any = {}) {
      for (const fn of handlers.get(type) ?? []) {
        fn(event);
      }
    },
    querySelector: (selector: string) => {
      if (!children.has(selector)) {
        children.set(selector, makeElement(`${id}${selector}`));
      }
      return children.get(selector);
    },
    querySelectorAll: () => [],
    focus() {},
    blur() {},
    setSelectionRange() {},
    appendChild() {},
    remove() {},
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      right: 320,
      bottom: 40,
      width: 320,
      height: 40,
    }),
  };
}

type Element = ReturnType<typeof makeElement>;

interface Booted {
  elements: Map<string, Element>;
  sent: any[];
  toWebview: (message: unknown) => void;
  acquireCalls: number;
}

function boot(): Booted {
  const source = readFileSync(path.resolve("webview-ui/main.js"), "utf8");
  const elements = new Map<string, Element>();
  const sent: any[] = [];
  let acquireCalls = 0;
  let saved: unknown;

  const elementFor = (id: string): Element => {
    if (!elements.has(id)) {
      elements.set(id, makeElement(id));
    }
    return elements.get(id)!;
  };

  const documentHandlers = new Map<string, Handler[]>();
  const documentStub = {
    getElementById: (id: string) => elementFor(id),
    querySelector: (selector: string) => elementFor(selector),
    querySelectorAll: () => [] as Element[],
    createElement: (tag: string) => makeElement(tag),
    addEventListener(type: string, fn: Handler) {
      const list = documentHandlers.get(type) ?? [];
      list.push(fn);
      documentHandlers.set(type, list);
    },
    removeEventListener() {},
    body: elementFor("body"),
    documentElement: elementFor("html"),
    visibilityState: "visible",
  };

  const windowHandlers = new Map<string, Handler[]>();
  const windowStub = {
    addEventListener(type: string, fn: Handler) {
      const list = windowHandlers.get(type) ?? [];
      list.push(fn);
      windowHandlers.set(type, list);
    },
    removeEventListener() {},
    matchMedia: () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
    getComputedStyle: () => ({
      lineHeight: "20px",
      fontSize: "13px",
      paddingTop: "0px",
      paddingBottom: "0px",
      borderTopWidth: "0px",
      borderBottomWidth: "0px",
      getPropertyValue: () => "",
    }),
    innerWidth: 1000,
    innerHeight: 800,
  };

  const sandbox = {
    document: documentStub,
    window: windowStub,
    acquireVsCodeApi: () => {
      acquireCalls += 1;
      return {
        postMessage: (message: any) => {
          sent.push(message);
          return true;
        },
        getState: () => saved,
        setState: (value: unknown) => {
          saved = value;
        },
      };
    },
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn: () => void) => setTimeout(fn, 0),
    console,
  };

  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "webview-ui/main.js" });

  return {
    elements,
    sent,
    acquireCalls,
    toWebview: (message: unknown) => {
      for (const fn of windowHandlers.get("message") ?? []) {
        fn({ data: message });
      }
    },
  };
}

const INIT = {
  type: "init",
  state: {
    attach: "*.ts",
    exclude: "vendor",
    projectStructure: true,
    diffFormat: true,
    files: false,
    promptTail: false,
    outputFile: "",
    clipboard: true,
  },
  hasWorkspace: true,
  canUndo: false,
  canRedo: false,
  previewPending: false,
  showExcludeField: true,
};

/** Objects built inside the VM carry that realm's prototypes; compare data. */
function plain(value: unknown): any {
  return JSON.parse(JSON.stringify(value));
}

test("the webview boots, asks for its bridge and renders the first state", () => {
  const webview = boot();

  assert.equal(webview.acquireCalls, 1, "the host bridge is requested once");
  // The webview must announce itself before the host sends "init": the host
  // holds "init" until it sees this, since a message posted before the
  // webview's own listener is attached is silently dropped (see
  // ReptclipViewProvider#sendInit). "ready" is the only thing sent at boot.
  assert.deepEqual(
    webview.sent.map((message) => message.type),
    ["ready"],
    "the webview announces it's ready before anything else",
  );

  webview.toWebview(INIT);

  const el = (id: string) => webview.elements.get(id)!;
  assert.equal(el("attach").value, "*.ts");
  assert.equal(el("exclude").value, "vendor");
  assert.equal(el("structure").checked, true);
  assert.equal(el("diffFormat").checked, true);
  assert.equal(el("files").checked, false);
  assert.equal(el("warning").hidden, true, "a workspace is open");
  assert.equal(el("runBtn").disabled, false);
  assert.equal(el("watchBtn").disabled, false);
  assert.equal(el("watchBtn").textContent, "Start");
  assert.equal(el("undoBtn").disabled, true, "nothing to undo yet");
  assert.equal(el("redoBtn").disabled, true);

  // After the ready handshake a live workspace asks the host to highlight the
  // attached patterns, so the first message out is the highlight request, not
  // a run.
  const highlight = webview.sent.find(
    (message) => message.type === "highlight",
  );
  assert.ok(highlight, JSON.stringify(webview.sent));
  assert.equal(highlight.attach, "*.ts");
});

test("the MCP actions chevron opens and closes its button menu", () => {
  const webview = boot();
  const el = (id: string) => webview.elements.get(id)!;
  el("mcpMenu").hidden = true;

  assert.equal(el("mcpMenu").hidden, true);
  el("mcpMenuBtn").dispatch("click", { stopPropagation() {} });
  assert.equal(el("mcpMenu").hidden, false);
  assert.equal(el("mcpMenuBtn").getAttribute("aria-expanded"), "true");
  el("mcpMenuBtn").dispatch("click", { stopPropagation() {} });
  assert.equal(el("mcpMenu").hidden, true);
  assert.equal(el("mcpMenuBtn").getAttribute("aria-expanded"), "false");

  webview.sent.length = 0;
  el("mcpConnectBtn").dispatch("click");
  assert.equal(el("mcpMenu").hidden, true);
  assert.deepEqual(plain(webview.sent.at(-1)), { type: "connectMcp" });

  el("mcpMenuBtn").dispatch("click", { stopPropagation() {} });
  webview.sent.length = 0;
  el("mcpResetTokenBtn").dispatch("click");
  assert.equal(el("mcpMenu").hidden, true);
  assert.deepEqual(plain(webview.sent.at(-1)), { type: "resetMcpToken" });
});

test("a pending preview changes Initial Context to Apply without changing watcher state", () => {
  const webview = boot();
  webview.toWebview({ ...INIT, canUndo: true, canRedo: true });
  const el = (id: string) => webview.elements.get(id)!;
  webview.toWebview({ type: "clipboardState", running: true });
  assert.equal(el("watchBtn").textContent, "Stop");
  assert.equal(el("watchBtn").getAttribute("aria-pressed"), "true");
  assert.equal(el("runBtn").textContent, "Initial Context");
  assert.equal(el("undoBtn").disabled, false);
  assert.equal(el("runBtn").disabled, false);

  webview.toWebview({ type: "previewState", pending: true });
  assert.equal(el("watchBtn").textContent, "Stop");
  assert.equal(el("watchBtn").getAttribute("aria-pressed"), "true");
  assert.equal(el("runBtn").textContent, "Apply");
  assert.equal(el("runBtn").disabled, false, "Apply stays clickable");
  assert.equal(
    el("undoBtn").disabled,
    true,
    "undo is locked while a preview waits",
  );
  assert.equal(el("redoBtn").disabled, true);
  assert.match(
    el("status").textContent,
    /Click "Apply" to accept the changes\. Close the preview to discard\./,
  );

  webview.sent.length = 0;
  el("runBtn").dispatch("click");
  assert.deepEqual(plain(webview.sent.at(-1)), { type: "applyPreview" });

  webview.toWebview({ type: "previewState", pending: false });
  assert.equal(el("watchBtn").textContent, "Stop");
  assert.equal(el("runBtn").textContent, "Initial Context");
  assert.equal(
    el("undoBtn").disabled,
    false,
    "undo returns after the decision",
  );
  assert.equal(el("status").textContent, "", "the apply hint is cleared");
});

test("a panel opened during a preview shows Apply on the context button", () => {
  const webview = boot();
  webview.toWebview({ ...INIT, previewPending: true, canUndo: true });
  const el = (id: string) => webview.elements.get(id)!;

  assert.equal(el("watchBtn").textContent, "Start");
  assert.equal(el("runBtn").textContent, "Apply");
  assert.equal(el("undoBtn").disabled, true);
  assert.equal(el("runBtn").disabled, false);
  assert.equal(el("runModeBtn").disabled, true);
});

test("the buttons post the state the host expects", () => {
  const webview = boot();
  webview.toWebview(INIT);
  const el = (id: string) => webview.elements.get(id)!;

  webview.sent.length = 0;
  el("runBtn").dispatch("click");
  // The exact state shape follows the panel's fields, which the maintainers
  // keep changing; the bridge contract is the message type plus the values the
  // host parses, so that is what this test pins.
  const run = plain(webview.sent.at(-1));
  assert.equal(run.type, "run");
  assert.equal(run.state.attach, "*.ts");
  assert.equal(run.state.exclude, "vendor");
  assert.equal(run.state.diffFormat, true);
  assert.equal(run.state.files, false);
  assert.match(el("status").textContent, /Working/);

  webview.sent.length = 0;
  el("watchBtn").dispatch("click");
  assert.deepEqual(plain(webview.sent.at(-1)), {
    type: "toggleClipboardWatcher",
  });

  webview.sent.length = 0;
  el("undoBtn").dispatch("click");
  assert.deepEqual(plain(webview.sent.at(-1)), { type: "undo" });

  webview.sent.length = 0;
  el("redoBtn").dispatch("click");
  assert.deepEqual(plain(webview.sent.at(-1)), { type: "redo" });
});

test("Initial Context starts clipboard watching if it is stopped", () => {
  const webview = boot();
  webview.toWebview(INIT);
  const el = (id: string) => webview.elements.get(id)!;

  webview.sent.length = 0;
  el("runBtn").dispatch("click");
  assert.deepEqual(
    plain(webview.sent.slice(-2)),
    [
      { type: "toggleClipboardWatcher" },
      {
        type: "run",
        state: {
          attach: "*.ts",
          exclude: "vendor",
          projectStructure: true,
          diffFormat: true,
          files: false,
          runMode: "normal",
        },
      },
    ],
  );

  webview.toWebview({ type: "clipboardState", running: true });
  webview.sent.length = 0;
  el("runBtn").dispatch("click");
  assert.equal(webview.sent.length, 1);
  assert.equal(webview.sent[0].type, "run");
});

test("the host's results land in the status line", () => {
  const webview = boot();
  webview.toWebview(INIT);
  const status = webview.elements.get("status")!;

  webview.toWebview({
    type: "runResult",
    ok: true,
    fileCount: 3,
    structureFileCount: 12,
    copiedToClipboard: true,
    writtenToFile: false,
    tokenCount: 1234,
  });
  assert.match(status.textContent, /3 file\(s\) attached/);
  assert.match(status.textContent, /12 file\(s\) in Project struct/);
  assert.match(status.textContent, /1\.2K token/);

  webview.toWebview({
    type: "executeResult",
    status: "Applied: 1 modified, 0 created, 0 deleted. Copied to clipboard.",
    isError: false,
  });
  assert.match(status.textContent, /^Applied: 1 modified/);
  assert.equal(status.classList.contains("status--error"), false);

  webview.toWebview({
    type: "executeResult",
    status: "Not applied. No files were changed.",
    isError: true,
  });
  assert.match(status.textContent, /^Not applied/);
  assert.equal(status.classList.contains("status--error"), true);
});

test("an empty workspace disables the actions and shows the warning", () => {
  const webview = boot();
  webview.toWebview({ ...INIT, hasWorkspace: false, state: {} });
  const el = (id: string) => webview.elements.get(id)!;

  assert.equal(el("warning").hidden, false);
  assert.equal(el("runBtn").disabled, true);
  assert.equal(el("watchBtn").disabled, true);
  // No highlight request without a workspace.
  assert.equal(
    webview.sent.some((message) => message.type === "highlight"),
    false,
  );
});

function pressKey(
  target: Element,
  key: string,
  extra: { shiftKey?: boolean; repeat?: boolean } = {},
): { prevented: boolean } {
  const seen = { prevented: false };
  target.dispatch("keydown", {
    key,
    shiftKey: false,
    repeat: false,
    ...extra,
    preventDefault: () => {
      seen.prevented = true;
    },
  });
  return seen;
}

test("Enter in a pattern box copies files only, while the Run button still runs everything", () => {
  const webview = boot();
  webview.toWebview(INIT);
  const el = (id: string) => webview.elements.get(id)!;

  for (const id of ["attach", "exclude"]) {
    webview.sent.length = 0;
    const seen = pressKey(el(id), "Enter");
    assert.equal(seen.prevented, true, `${id}: Enter must not add a newline`);
    const message = plain(webview.sent.at(-1));
    assert.equal(message.type, "runFiles", id);
    assert.equal(message.state.attach, "*.ts", id);
    assert.equal(message.state.exclude, "vendor", id);
    assert.match(el("status").textContent, /Copying files/, id);
  }

  webview.sent.length = 0;
  el("runBtn").dispatch("click");
  assert.equal(webview.sent.at(-1).type, "run");
});

test("Shift+Enter and a held Enter do not trigger a copy", () => {
  const webview = boot();
  webview.toWebview(INIT);
  const attach = webview.elements.get("attach")!;

  webview.sent.length = 0;
  const shifted = pressKey(attach, "Enter", { shiftKey: true });
  assert.equal(shifted.prevented, false, "Shift+Enter inserts a newline");
  pressKey(attach, "Enter", { repeat: true });
  assert.equal(
    webview.sent.some((message) => message.type === "runFiles"),
    false,
    JSON.stringify(webview.sent),
  );
});

test("a files-only result says only the files were copied, with count and tokens", () => {
  const webview = boot();
  webview.toWebview(INIT);
  const status = webview.elements.get("status")!;

  webview.toWebview({
    type: "runResult",
    ok: true,
    fileCount: 3,
    copiedToClipboard: true,
    writtenToFile: false,
    tokenCount: 1234,
    filesOnly: true,
  });
  assert.match(status.textContent, /^Files copied to clipboard/);
  assert.match(status.textContent, /files only/);
  assert.match(status.textContent, /no AI instructions/);
  assert.match(status.textContent, /3 file\(s\)/);
  assert.match(status.textContent, /1\.2K token/);
  assert.doesNotMatch(status.textContent, /^Context/);
  assert.doesNotMatch(status.textContent, /in Project struct/);

  webview.toWebview({
    type: "runResult",
    ok: true,
    fileCount: 1,
    copiedToClipboard: true,
    writtenToFile: true,
    tokenCount: 10,
    filesOnly: true,
  });
  assert.match(
    status.textContent,
    /^Files copied to clipboard and written to file/,
  );
});
