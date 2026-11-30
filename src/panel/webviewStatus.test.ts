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

test("a click posts the full status text with a request id", () => {
  const view = boot();
  view.els.status.textContent =
    "Error: Invalid commands: line 1 (src/core/**/*.ts): unknown command";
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
  view.els.status.textContent = "Error: boom";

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
  view.els.status.textContent = "";
  view.clickStatus();
  assert.equal(view.posted.length, 0);
});

test("a success ack marks the copied state, announces it, and clears on the timer", () => {
  const view = boot();
  view.els.status.textContent = "Applied: 1 modified";
  view.clickStatus();
  view.fromHost({
    type: "statusCopyResult",
    ok: true,
    requestId: view.lastRequestId(),
  });

  assert.equal(view.els.status.classList.contains("status--copied"), true);
  assert.equal(
    view.els["status-copy-feedback"].textContent,
    "Status copied to clipboard",
  );

  view.flushTimers();
  assert.equal(view.els.status.classList.contains("status--copied"), false);
  assert.equal(view.els["status-copy-feedback"].textContent, "");
});

test("a failure ack reports the failure", () => {
  const view = boot();
  view.els.status.textContent = "Error: boom";
  view.clickStatus();
  view.fromHost({
    type: "statusCopyResult",
    ok: false,
    requestId: view.lastRequestId(),
  });

  assert.equal(view.els.status.classList.contains("status--copied"), false);
  assert.equal(
    view.els["status-copy-feedback"].textContent,
    "Could not copy the status",
  );
});

test("an ack that arrives after the status changed does not mark the new text", () => {
  const view = boot();
  view.els.status.textContent = "Error: first";
  view.clickStatus();
  const id = view.lastRequestId();

  view.fromHost({ type: "runProgress", text: "Working…" });
  view.fromHost({ type: "statusCopyResult", ok: true, requestId: id });

  assert.equal(view.els.status.textContent, "Working…");
  assert.equal(view.els.status.classList.contains("status--copied"), false);
  assert.equal(view.els["status-copy-feedback"].textContent, "");
});

test("a new status clears the feedback and cancels its timer", () => {
  const view = boot();
  view.els.status.textContent = "Applied: 1 modified";
  view.clickStatus();
  view.fromHost({
    type: "statusCopyResult",
    ok: true,
    requestId: view.lastRequestId(),
  });
  assert.equal(view.els.status.classList.contains("status--copied"), true);
  assert.equal(view.pendingTimers(), 1);

  view.fromHost({ type: "runProgress", text: "Working…" });
  assert.equal(view.els.status.classList.contains("status--copied"), false);
  assert.equal(view.els["status-copy-feedback"].textContent, "");
  assert.equal(view.pendingTimers(), 0, "the old timer must be cancelled");
});

test("a slower first click cannot overwrite the feedback of the second", () => {
  const view = boot();
  view.els.status.textContent = "Error: boom";
  view.clickStatus();
  const firstId = view.lastRequestId();
  view.clickStatus();
  const secondId = view.lastRequestId();
  assert.notEqual(firstId, secondId);

  // The first write failed, the second one succeeded; only the newest may speak.
  view.fromHost({ type: "statusCopyResult", ok: false, requestId: firstId });
  assert.equal(view.els["status-copy-feedback"].textContent, "");

  view.fromHost({ type: "statusCopyResult", ok: true, requestId: secondId });
  assert.equal(view.els.status.classList.contains("status--copied"), true);
  assert.equal(
    view.els["status-copy-feedback"].textContent,
    "Status copied to clipboard",
  );
});

test("a duplicate ack for the same request is ignored", () => {
  const view = boot();
  view.els.status.textContent = "Error: boom";
  view.clickStatus();
  const id = view.lastRequestId();

  view.fromHost({ type: "statusCopyResult", ok: true, requestId: id });
  view.fromHost({ type: "statusCopyResult", ok: false, requestId: id });
  assert.equal(view.els.status.classList.contains("status--copied"), true);
  assert.equal(
    view.els["status-copy-feedback"].textContent,
    "Status copied to clipboard",
  );
});

test("a newer confirmation cancels the older timer", () => {
  const view = boot();
  view.els.status.textContent = "Error: boom";

  view.clickStatus();
  view.fromHost({
    type: "statusCopyResult",
    ok: true,
    requestId: view.lastRequestId(),
  });
  assert.equal(view.pendingTimers(), 1);

  view.clickStatus();
  view.fromHost({
    type: "statusCopyResult",
    ok: true,
    requestId: view.lastRequestId(),
  });
  assert.equal(
    view.pendingTimers(),
    1,
    "the first timer must be cancelled, not stacked",
  );

  view.flushTimers();
  assert.equal(view.els.status.classList.contains("status--copied"), false);
});

test("a non-boolean ok is not a success", () => {
  const view = boot();
  view.els.status.textContent = "Error: boom";
  view.clickStatus();
  view.fromHost({
    type: "statusCopyResult",
    ok: "false",
    requestId: view.lastRequestId(),
  });

  assert.equal(view.els.status.classList.contains("status--copied"), false);
  assert.equal(
    view.els["status-copy-feedback"].textContent,
    "Could not copy the status",
  );
});
