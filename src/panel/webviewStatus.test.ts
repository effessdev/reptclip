// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";

const source = readFileSync(
  resolve(__dirname, "../../webview-ui/main.js"),
  "utf8",
);

/**
 * Loads the real webview script in a VM with the smallest DOM it needs. The
 * script is a browser IIFE, so there is no module to import and no jsdom in
 * this repository; this stub is what lets the click/keyboard/ack state machine
 * be exercised as code rather than by grepping its text.
 */
function boot() {
  const posted: Array<{ type: string; text?: string; requestId?: number }> = [];
  const handlers: Record<
    string,
    Record<string, Array<(event: any) => void>>
  > = {};
  const timers = new Map<number, () => void>();
  let timerId = 0;

  function makeEl(id: string) {
    const classes = new Set<string>();
    return {
      id,
      value: "",
      checked: false,
      hidden: false,
      disabled: false,
      textContent: "",
      innerHTML: "",
      tabIndex: -1,
      style: {} as Record<string, string>,
      selectionStart: 0,
      scrollTop: 0,
      classList: {
        add: (c: string) => classes.add(c),
        remove: (c: string) => classes.delete(c),
        toggle: (c: string, on?: boolean) =>
          on ? classes.add(c) : classes.delete(c),
        contains: (c: string) => classes.has(c),
      },
      addEventListener(type: string, fn: (event: any) => void) {
        ((handlers[id] ??= {})[type] ??= []).push(fn);
      },
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        bottom: 0,
        width: 0,
      }),
      querySelectorAll: () => [],
      setAttribute() {},
      appendChild() {},
      focus() {},
      setSelectionRange() {},
    };
  }

  const els: Record<string, ReturnType<typeof makeEl>> = {};
  const document = {
    getElementById: (id: string) => (els[id] ??= makeEl(id)),
    querySelector: () => makeEl("divider"),
    createElement: () => makeEl("created"),
    body: { classList: { toggle() {} } },
    addEventListener(type: string, fn: (event: any) => void) {
      ((handlers.document ??= {})[type] ??= []).push(fn);
    },
  };
  const window = {
    matchMedia: () => ({ matches: false }),
    addEventListener(type: string, fn: (event: any) => void) {
      ((handlers.window ??= {})[type] ??= []).push(fn);
    },
    getComputedStyle: () => ({
      lineHeight: "20px",
      fontSize: "14px",
      paddingTop: "0px",
      paddingBottom: "0px",
      borderTopWidth: "0px",
      borderBottomWidth: "0px",
    }),
    scrollX: 0,
    scrollY: 0,
  };

  const context = vm.createContext({
    document,
    window,
    acquireVsCodeApi: () => ({ postMessage: (m: any) => posted.push(m) }),
    setTimeout: (fn: () => void) => {
      timerId += 1;
      timers.set(timerId, fn);
      return timerId;
    },
    clearTimeout: (id: number) => timers.delete(id),
    console,
  });
  vm.runInContext(source, context);

  const dispatch = (id: string, type: string, event: any) => {
    for (const fn of handlers[id]?.[type] ?? []) {
      fn(event);
    }
  };

  return {
    els,
    posted,
    clickStatus: () => dispatch("status", "click", {}),
    pressStatus: (key: string, repeat = false) => {
      const event = {
        key,
        repeat,
        prevented: false,
        preventDefault() {
          this.prevented = true;
        },
      };
      dispatch("status", "keydown", event);
      return event;
    },
    fromHost: (data: unknown) => dispatch("window", "message", { data }),
    flushTimers: () => {
      const callbacks = [...timers.values()];
      timers.clear();
      callbacks.forEach((fn) => fn());
    },
    pendingTimers: () => timers.size,
    lastRequestId: () => posted.at(-1)?.requestId,
  };
}

// Drives status text through the same messages the real extension sends,
// since copyStatus() now reads the closed-over `statusText`/`busy` state set
// by setStatus(), not the DOM — poking textContent directly no longer works.
function setError(view: ReturnType<typeof boot>, text: string) {
  view.fromHost({ type: "runResult", ok: false, error: text });
}

test("a click posts the full status text with a request id", () => {
  const view = boot();
  setError(
    view,
    "Invalid commands: line 1 (src/core/**/*.ts): unknown command",
  );
  view.clickStatus();
  assert.equal(view.posted.length, 1);
  assert.equal(view.posted[0].type, "copyStatus");
  assert.equal(
    view.posted[0].text,
    "Error: Invalid commands: line 1 (src/core/**/*.ts): unknown command",
  );
  assert.equal(view.posted[0].requestId, 1);
});

test("Enter and Space copy, suppress their default, and ignore key repeat", () => {
  const view = boot();
  setError(view, "boom");

  const enter = view.pressStatus("Enter");
  assert.equal(enter.prevented, true);
  assert.equal(view.posted.at(-1)?.type, "copyStatus");

  const space = view.pressStatus(" ");
  assert.equal(space.prevented, true);
  assert.equal(view.posted.length, 2);

  const held = view.pressStatus("Enter", true);
  assert.equal(view.posted.length, 2, "a held key must not copy repeatedly");
  // A held Space must not scroll the overflowing status area either.
  assert.equal(held.prevented, true);
  assert.equal(view.pressStatus(" ", true).prevented, true);

  const other = view.pressStatus("a");
  assert.equal(other.prevented, false, "unrelated keys keep their default");
  assert.equal(view.posted.length, 2);
});

test("an empty status posts nothing", () => {
  const view = boot();
  view.clickStatus();
  assert.equal(view.posted.length, 0);
});

test("a busy status (in-progress work) posts nothing and is not copyable", () => {
  const view = boot();
  view.fromHost({ type: "runProgress", text: "Working…" });
  view.clickStatus();
  assert.equal(view.posted.length, 0);
  assert.equal(view.els.status.classList.contains("status--copyable"), false);
  assert.equal(view.els.status.tabIndex, -1);
});

test("a finished result is copyable and busy work is not", () => {
  const view = boot();
  assert.equal(
    view.els.status.classList.contains("status--copyable"),
    false,
    "nothing to copy yet",
  );

  setError(view, "boom");
  assert.equal(view.els.status.classList.contains("status--copyable"), true);
  assert.equal(view.els.status.tabIndex, 0);

  view.fromHost({ type: "runProgress", text: "Working…" });
  assert.equal(view.els.status.classList.contains("status--copyable"), false);
  assert.equal(view.els.status.tabIndex, -1);
});

test("a success ack prefixes the status, announces it, and reverts on the timer", () => {
  const view = boot();
  setError(view, "boom");
  view.clickStatus();
  view.fromHost({
    type: "statusCopyResult",
    ok: true,
    requestId: view.lastRequestId(),
  });

  assert.equal(view.els.status.textContent, "(✓ Copied) Error: boom");
  assert.equal(
    view.els["status-copy-feedback"].textContent,
    "Status copied to clipboard",
  );

  view.flushTimers();
  assert.equal(view.els.status.textContent, "Error: boom");
  assert.equal(view.els["status-copy-feedback"].textContent, "");
});

test("a failure ack reports the failure", () => {
  const view = boot();
  setError(view, "boom");
  view.clickStatus();
  view.fromHost({
    type: "statusCopyResult",
    ok: false,
    requestId: view.lastRequestId(),
  });

  assert.equal(view.els.status.textContent, "(Copy failed) Error: boom");
  assert.equal(
    view.els["status-copy-feedback"].textContent,
    "Could not copy the status",
  );
});

test("an ack that arrives after the status changed is ignored", () => {
  const view = boot();
  setError(view, "first");
  view.clickStatus();
  const id = view.lastRequestId();

  view.fromHost({ type: "runProgress", text: "Working…" });
  view.fromHost({ type: "statusCopyResult", ok: true, requestId: id });

  assert.equal(view.els.status.textContent, "Working…");
  assert.equal(view.els["status-copy-feedback"].textContent, "");
});

test("only the newest click's ack may set feedback, and its timer isn't stacked", () => {
  const view = boot();
  setError(view, "boom");
  view.clickStatus();
  const firstId = view.lastRequestId();
  view.clickStatus();
  const secondId = view.lastRequestId();
  assert.notEqual(firstId, secondId);

  // A stale id (from the first click) must not be able to speak once a
  // second click has been made, even though the status text hasn't changed.
  view.fromHost({ type: "statusCopyResult", ok: false, requestId: firstId });
  assert.equal(view.els["status-copy-feedback"].textContent, "");

  view.fromHost({ type: "statusCopyResult", ok: true, requestId: secondId });
  assert.equal(view.els.status.textContent, "(✓ Copied) Error: boom");
  assert.equal(view.pendingTimers(), 1, "the stale ack must not start a timer");
});

test("a non-boolean ok is not treated as a success", () => {
  const view = boot();
  setError(view, "boom");
  view.clickStatus();
  view.fromHost({
    type: "statusCopyResult",
    ok: "false",
    requestId: view.lastRequestId(),
  });

  assert.equal(view.els.status.textContent, "(Copy failed) Error: boom");
  assert.equal(
    view.els["status-copy-feedback"].textContent,
    "Could not copy the status",
  );
});
