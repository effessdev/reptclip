// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

// Runs inside the webview sandbox. Talks to the extension host purely via
// postMessage — no direct filesystem/clipboard access from here.
(function () {
  const vscode = acquireVsCodeApi();

  const els = {
    attach: document.getElementById("attach"),
    exclude: document.getElementById("exclude"),
    patternPair: document.getElementById("pattern-pair"),
    attachSection: document.getElementById("attach-section"),
    excludeSection: document.getElementById("exclude-section"),
    structure: document.getElementById("structure"),
    diffFormat: document.getElementById("diffFormat"),
    files: document.getElementById("files"),
    runGroup: document.getElementById("runGroup"),
    runBtn: document.getElementById("runBtn"),
    runModeBtn: document.getElementById("runModeBtn"),
    runModeLetter: document.getElementById("runModeLetter"),
    runModeMenu: document.getElementById("runModeMenu"),
    mcpGroup: document.getElementById("mcpGroup"),
    mcpMenuBtn: document.getElementById("mcpMenuBtn"),
    mcpMenu: document.getElementById("mcpMenu"),
    mcpConnectBtn: document.getElementById("mcpConnectBtn"),
    mcpResetTokenBtn: document.getElementById("mcpResetTokenBtn"),
    watchBtn: document.getElementById("watchBtn"),
    undoBtn: document.getElementById("undoBtn"),
    redoBtn: document.getElementById("redoBtn"),
    mcpBtn: document.getElementById("mcpBtn"),
    status: document.getElementById("status"),
    warning: document.getElementById("warning"),
    suggest: document.getElementById("suggest"),
    attachBackdrop: document.getElementById("attach-backdrop"),
    excludeBackdrop: document.getElementById("exclude-backdrop"),
  };

  // The attach/exclude boxes drive autocomplete; the output box does not.
  const patternFields = [els.attach, els.exclude];

  // Set from the "init" message; reptclip.showExcludeField defaults to false.
  let showExcludeField = false;

  // --- Token highlighting -------------------------------------------------
  // Textareas can't color individual tokens, so a read-only "backdrop" div
  // sits behind each one (with transparent textarea text on top) and mirrors
  // its content with a colored span per pattern token. A token turns green
  // when it matches at least one file, yellow when it matches none.
  const editors = new Map([
    [
      els.attach,
      { key: "attach", input: els.attach, backdrop: els.attachBackdrop },
    ],
    [
      els.exclude,
      { key: "exclude", input: els.exclude, backdrop: els.excludeBackdrop },
    ],
  ]);

  const highlightState = {
    requestId: 0,
    flags: { attach: [], exclude: [] },
  };

  function escapeHtml(s) {
    return s.replace(/[&<>]/g, (c) =>
      c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;",
    );
  }

  // Mirrors the extension host's tokenizer: whitespace separates tokens and
  // quotes let a token contain spaces (quotes stripped from the returned text).
  // Also records each token's raw [start, end) range so the backdrop can wrap
  // the exact typed characters (quotes included) in a colored span. Keeping
  // this in lockstep with the host guarantees flag indices line up.
  function scanTokens(input) {
    const tokens = [];
    let i = 0;
    let start = -1;
    let text = "";
    const flush = (end) => {
      if (start !== -1 && text.length > 0) {
        tokens.push({ start, end, text });
      }
      start = -1;
      text = "";
    };
    while (i < input.length) {
      const ch = input[i];
      if (ch === '"' || ch === "'") {
        if (start === -1) {
          start = i;
        }
        let j = i + 1;
        while (j < input.length && input[j] !== ch) {
          text += input[j];
          j++;
        }
        i = j + 1; // skip the closing quote (or run past EOF)
        continue;
      }
      if (/\s/.test(ch)) {
        flush(i);
        i++;
        continue;
      }
      if (start === -1) {
        start = i;
      }
      text += ch;
      i++;
    }
    flush(input.length);
    return tokens;
  }

  function renderBackdrop(editor) {
    const { input, backdrop, key } = editor;
    if (!backdrop) {
      return;
    }
    const flags = highlightState.flags[key];
    const tokens = scanTokens(input.value);
    let html = "";
    let pos = 0;
    tokens.forEach((t, idx) => {
      html += escapeHtml(input.value.slice(pos, t.start));
      const cls =
        idx < flags.length ? (flags[idx] ? "hl-match" : "hl-nomatch") : "";
      const body = escapeHtml(input.value.slice(t.start, t.end));
      html += cls ? `<span class="${cls}">${body}</span>` : body;
      pos = t.end;
    });
    html += escapeHtml(input.value.slice(pos));
    backdrop.innerHTML = html;
    backdrop.scrollTop = input.scrollTop;
  }

  function requestHighlight() {
    const requestId = ++highlightState.requestId;
    vscode.postMessage({
      type: "highlight",
      requestId,
      attach: els.attach.value,
      exclude: els.exclude.value,
    });
  }
  const requestHighlightDebounced = debounce(requestHighlight, 200);

  const completion = {
    el: null, // textarea the dropdown is attached to
    items: [], // current suggestion strings
    index: -1, // highlighted item
    start: 0, // cursor offset where the active token began
    requestId: 0, // guards against out-of-order suggestResult replies
  };

  function currentState() {
    return {
      attach: els.attach.value,
      exclude: els.exclude.value,
      projectStructure: els.structure.checked,
      diffFormat: els.diffFormat.checked,
      files: els.files.checked,
      runMode,
    };
  }

  function debounce(fn, waitMs) {
    let timer;
    const wrapped = (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), waitMs);
    };
    // Run a pending call immediately (used when the view is about to hide).
    wrapped.flush = () => {
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
        fn();
      }
    };
    return wrapped;
  }

  function persist() {
    vscode.postMessage({ type: "stateChanged", state: currentState() });
  }
  const persistDebounced = debounce(persist, 300);

  function setStatus(text, isError = false) {
    els.status.textContent = text;
    els.status.classList.toggle("status--error", isError);
  }

  // Compact token count for the status line, e.g. 1234 -> "1.2K", 950 -> "950", 1,234,567 -> "1.2M".
  function formatTokenCount(count) {
    if (count < 1000) {
      return String(count);
    }
    if (count < 1000000) {
      const thousands = count / 1000;
      // Trim a trailing ".0" so exact thousands read as "2K" rather than "2.0K".
      return `${thousands.toFixed(1).replace(/\.0$/, "")}K`;
    }
    const millions = count / 1000000;
    // Trim a trailing ".0" so exact millions read as "2M" rather than "2.0M".
    return `${millions.toFixed(1).replace(/\.0$/, "")}M`;
  }

  function updateFileControlsVisibility() {
    const shouldShow = els.files.checked;
    els.patternPair.hidden = !shouldShow;
    els.attachSection.hidden = !shouldShow;
    els.excludeSection.hidden = !shouldShow || !showExcludeField;
    document.body.classList.toggle("hide-exclude-field", !showExcludeField);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function run() {
    setStatus("Working…");
    vscode.postMessage({ type: "run", state: currentState() });
  }

  // Enter in "Files to include" / "Files to exclude": copies only the matched
  // files, without AI instructions, project info or the prompt tail.
  function runFiles() {
    setStatus("Copying files…");
    vscode.postMessage({ type: "runFiles", state: currentState() });
  }

  // The host reads the clipboard (the webview sandbox has no clipboard
  // access), reads its block-type header, and runs it through the matching
  // pipeline (cat/outline/grep/read-lines, or Search/Replace diffs).
  // The run button becomes Apply while a write preview is pending. Its fixed
  // width keeps the action bar layout stable across the label change.
  let previewPending = false;
  let workspaceOpen = false;
  let clipboardRunning = false;
  let undoAvailable = false;
  let redoAvailable = false;

  function refreshActions() {
    els.watchBtn.textContent = clipboardRunning ? "Stop" : "Start";
    els.watchBtn.title = clipboardRunning
      ? "Stop watching the clipboard for ReptClip blocks"
      : "Start watching the clipboard for ReptClip blocks";
    els.watchBtn.setAttribute("aria-pressed", String(clipboardRunning));
    els.watchBtn.disabled = !workspaceOpen && !clipboardRunning;
    els.runBtn.textContent = previewPending ? "Apply" : "Initial Context";
    els.runBtn.disabled = !workspaceOpen;
    els.runModeBtn.disabled = !workspaceOpen || previewPending;
    if (els.runModeBtn.disabled) {
      closeRunModeMenu();
    }
    els.undoBtn.disabled = !workspaceOpen || !undoAvailable || previewPending;
    els.redoBtn.disabled = !workspaceOpen || !redoAvailable || previewPending;
  }

  // --- Context detail mode split button ------------------------------------
  // The selected mode is part of the panel state: it is saved with the other
  // controls (in `.reptclip/ui-state.json`) and restored from "init". It is
  // sent along with every "run" message, where the extension host uses it to
  // pick the Tips in AI instructions and the file list token limit.
  const RUN_MODES = {
    strict: { letter: "S", label: "Strict" },
    normal: { letter: "N", label: "Normal" },
    lazy: { letter: "L", label: "Lazy" },
  };
  let runMode = "normal";

  function runModeTitle(mode) {
    return `Context detail level: ${RUN_MODES[mode].label}`;
  }

  function openRunModeMenu() {
    els.runModeMenu.hidden = false;
    els.runModeBtn.classList.add("open");
    els.runModeBtn.setAttribute?.("aria-expanded", "true");
    positionRunModeMenu();
  }

  // The menu is position: fixed so the panel's overflow: hidden cannot clip
  // it. Its coordinates are clamped to the viewport: it opens upward when
  // there is room, flips downward otherwise, and caps its height to the space
  // available so the items stay scrollable in a short panel.
  function positionRunModeMenu() {
    const menu = els.runModeMenu;
    const btn = els.runModeBtn;
    const rect = btn.getBoundingClientRect?.();
    if (!rect) {
      return;
    }
    const viewportW =
      window.innerWidth || document.documentElement?.clientWidth || 1024;
    const viewportH =
      window.innerHeight || document.documentElement?.clientHeight || 768;
    const gap = 6;
    const margin = 8;

    menu.style.maxHeight = "";
    menu.style.top = "";
    menu.style.left = "";

    const menuRect = menu.getBoundingClientRect?.();
    const menuW = menuRect?.width || 240;
    const menuH = menuRect?.height || 0;

    // Horizontal: align with the button's right edge, clamped to the viewport.
    let left = rect.right - menuW;
    if (left < margin) {
      left = margin;
    }
    if (left + menuW > viewportW - margin) {
      left = Math.max(margin, viewportW - margin - menuW);
    }

    const spaceAbove = rect.top - gap - margin;
    const spaceBelow = viewportH - rect.bottom - gap - margin;

    if (spaceAbove >= menuH || spaceAbove >= spaceBelow) {
      menu.style.left = `${left}px`;
      menu.style.top = `${Math.max(margin, rect.top - gap - menuH)}px`;
      if (menuH > spaceAbove) {
        menu.style.maxHeight = `${Math.max(80, spaceAbove)}px`;
      }
    } else {
      menu.style.left = `${left}px`;
      menu.style.top = `${rect.bottom + gap}px`;
      if (menuH > spaceBelow) {
        menu.style.maxHeight = `${Math.max(80, spaceBelow)}px`;
      }
    }
  }

  function closeRunModeMenu() {
    if (els.runModeMenu.hidden) {
      return;
    }
    els.runModeMenu.hidden = true;
    els.runModeBtn.classList.remove("open");
    els.runModeBtn.setAttribute?.("aria-expanded", "false");
  }

  function selectRunMode(mode) {
    if (!RUN_MODES[mode]) {
      return;
    }
    runMode = mode;
    els.runModeLetter.textContent = RUN_MODES[mode].letter;
    els.runModeBtn.title = runModeTitle(mode);
    els.runModeBtn.setAttribute?.(
      "aria-label",
      `${runModeTitle(mode)}. Click to change.`,
    );
    const items = els.runModeMenu.querySelectorAll?.(".run-mode-item") ?? [];
    items.forEach((item) => {
      item.classList.toggle("selected", item.dataset.mode === mode);
    });
  }

  els.runModeBtn.addEventListener("click", (event) => {
    // Keep the document-level "outside click" listener from seeing this as
    // a click outside the menu (it would close the menu right after opening).
    event?.stopPropagation?.();
    if (els.runModeBtn.disabled) {
      return;
    }
    if (els.runModeMenu.hidden) {
      openRunModeMenu();
    } else {
      closeRunModeMenu();
    }
  });

  const runModeItems =
    els.runModeMenu.querySelectorAll?.(".run-mode-item") ?? [];
  runModeItems.forEach((item) => {
    item.addEventListener("click", () => {
      selectRunMode(item.dataset.mode);
      persist();
      closeRunModeMenu();
    });
  });

  document.addEventListener("click", (event) => {
    if (els.runModeMenu.hidden) {
      return;
    }
    const group = els.runGroup;
    if (group?.contains && event?.target && group.contains(event.target)) {
      return;
    }
    closeRunModeMenu();
  });

  document.addEventListener("keydown", (event) => {
    if (event?.key === "Escape") {
      closeRunModeMenu();
    }
  });

  window.addEventListener("resize", () => {
    if (!els.runModeMenu.hidden) {
      positionRunModeMenu();
    }
  });

  // --- MCP actions menu ---------------------------------------------------
  function openMcpMenu() {
    els.mcpMenu.hidden = false;
    els.mcpMenuBtn.classList.add("open");
    els.mcpMenuBtn.setAttribute?.("aria-expanded", "true");
    els.mcpMenu.style.maxHeight = "";

    const rect = els.mcpMenuBtn.getBoundingClientRect?.();
    if (!rect) {
      return;
    }
    const viewportW =
      window.innerWidth || document.documentElement?.clientWidth || 1024;
    const viewportH =
      window.innerHeight || document.documentElement?.clientHeight || 768;
    const gap = 6;
    const margin = 8;
    const menuRect = els.mcpMenu.getBoundingClientRect?.();
    const menuW = menuRect?.width || 180;
    const menuH = menuRect?.height || 0;
    const left = Math.max(
      margin,
      Math.min(rect.right - menuW, viewportW - margin - menuW),
    );
    const spaceAbove = rect.top - gap - margin;
    const spaceBelow = viewportH - rect.bottom - gap - margin;

    els.mcpMenu.style.left = `${left}px`;
    if (spaceAbove >= menuH || spaceAbove >= spaceBelow) {
      els.mcpMenu.style.top = `${Math.max(margin, rect.top - gap - menuH)}px`;
      if (menuH > spaceAbove) {
        els.mcpMenu.style.maxHeight = `${Math.max(80, spaceAbove)}px`;
      }
    } else {
      els.mcpMenu.style.top = `${rect.bottom + gap}px`;
      if (menuH > spaceBelow) {
        els.mcpMenu.style.maxHeight = `${Math.max(80, spaceBelow)}px`;
      }
    }
  }

  function closeMcpMenu() {
    if (els.mcpMenu.hidden) {
      return;
    }
    els.mcpMenu.hidden = true;
    els.mcpMenuBtn.classList.remove("open");
    els.mcpMenuBtn.setAttribute?.("aria-expanded", "false");
  }

  els.mcpMenuBtn.addEventListener("click", (event) => {
    event?.stopPropagation?.();
    if (els.mcpMenu.hidden) {
      openMcpMenu();
    } else {
      closeMcpMenu();
    }
  });

  els.mcpMenu.querySelectorAll?.(".run-mode-item").forEach((item) => {
    item.addEventListener("click", closeMcpMenu);
  });

  els.mcpConnectBtn.addEventListener("click", () => {
    closeMcpMenu();
    vscode.postMessage({ type: "connectMcp" });
  });

  els.mcpResetTokenBtn.addEventListener("click", () => {
    closeMcpMenu();
    vscode.postMessage({ type: "resetMcpToken" });
  });

  document.addEventListener("click", (event) => {
    if (!els.mcpMenu.hidden && !els.mcpGroup.contains?.(event?.target)) {
      closeMcpMenu();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event?.key === "Escape") {
      closeMcpMenu();
    }
  });

  window.addEventListener("resize", () => {
    if (!els.mcpMenu.hidden) {
      openMcpMenu();
    }
  });

  function undo() {
    setStatus("Undoing…");
    vscode.postMessage({ type: "undo" });
  }

  function redo() {
    setStatus("Redoing…");
    vscode.postMessage({ type: "redo" });
  }

  // --- Autocomplete -------------------------------------------------------

  // Returns the token under the caret: where it starts and the prefix typed so
  // far. A token is bounded by whitespace or a quote on either side.
  function tokenAtCursor(el) {
    const text = el.value;
    const cursor = el.selectionStart;
    let i = cursor - 1;
    while (i >= 0 && !/[\s"']/.test(text[i])) {
      i--;
    }
    return { start: i + 1, prefix: text.slice(i + 1, cursor) };
  }

  function hideSuggestions() {
    els.suggest.hidden = true;
    completion.items = [];
    completion.index = -1;
    completion.el = null;
  }

  function requestSuggestions(el) {
    const { start, prefix } = tokenAtCursor(el);
    completion.el = el;
    completion.start = start;

    if (!prefix) {
      hideSuggestions();
      return;
    }

    const requestId = ++completion.requestId;
    vscode.postMessage({ type: "suggest", requestId, prefix });
  }
  const requestSuggestionsDebounced = debounce(requestSuggestions, 120);

  // Splits a candidate path into its directory prefix and final segment so
  // the dropdown can de-emphasize the folder part (matters now that
  // suggestions can match by file name deep in the tree).
  function splitPath(item) {
    const cut = item.endsWith("/") ? item.length - 1 : item.length;
    const slash = item.lastIndexOf("/", cut - 1);
    return slash === -1
      ? { dir: "", name: item }
      : { dir: item.slice(0, slash + 1), name: item.slice(slash + 1) };
  }

  function renderSuggestions(items) {
    const el = completion.el;
    if (!el) {
      return;
    }

    completion.items = items;
    completion.index = items.length > 0 ? 0 : -1;

    while (els.suggest.firstChild) {
      els.suggest.removeChild(els.suggest.firstChild);
    }
    items.forEach((item, idx) => {
      const isFolder = item.endsWith("/");
      const row = document.createElement("div");
      row.className = "item" + (idx === completion.index ? " active" : "");
      row.setAttribute("role", "option");

      const label = document.createElement("span");
      const { dir, name } = splitPath(item);
      if (dir) {
        const dirSpan = document.createElement("span");
        dirSpan.className = "dir";
        dirSpan.textContent = dir;
        label.appendChild(dirSpan);
      }
      const nameSpan = document.createElement("span");
      nameSpan.className = "name";
      nameSpan.textContent = name;
      label.appendChild(nameSpan);

      const kind = document.createElement("span");
      kind.className = "kind";
      kind.textContent = isFolder ? "folder" : "file";

      row.append(label, kind);
      // mousedown (not click) so it fires before the textarea loses focus.
      row.addEventListener("mousedown", (event) => {
        event.preventDefault();
        acceptSuggestion(idx);
      });
      els.suggest.appendChild(row);
    });

    if (items.length === 0) {
      hideSuggestions();
      return;
    }

    // Unhide first so the box can be measured before it is positioned.
    els.suggest.hidden = false;
    positionSuggestions(el);
  }

  // Pixel position of the character at `pos` inside a textarea, relative to
  // the textarea's own top-left (before subtracting its scroll offset). Uses
  // an off-screen mirror element with identical text metrics.
  function caretPosition(el, pos) {
    const cs = getComputedStyle(el);
    const mirror = document.createElement("div");
    [
      "fontFamily",
      "fontSize",
      "fontWeight",
      "fontStyle",
      "letterSpacing",
      "lineHeight",
      "textTransform",
      "tabSize",
      "whiteSpace",
      "overflowWrap",
      "wordBreak",
      "paddingTop",
      "paddingRight",
      "paddingBottom",
      "paddingLeft",
    ].forEach((prop) => {
      mirror.style[prop] = cs[prop];
    });
    mirror.style.position = "absolute";
    mirror.style.visibility = "hidden";
    mirror.style.top = "0";
    mirror.style.left = "0";
    mirror.style.boxSizing = "border-box";
    mirror.style.width = `${el.clientWidth}px`;
    mirror.textContent = el.value.slice(0, pos);

    const marker = document.createElement("span");
    marker.textContent = "\u200b";
    mirror.appendChild(marker);
    document.body.appendChild(mirror);

    const lineHeight =
      parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5;
    const result = {
      left: marker.offsetLeft,
      top: marker.offsetTop,
      height: lineHeight,
    };
    document.body.removeChild(mirror);
    return result;
  }

  // Places the dropdown (position: fixed, viewport coordinates) next to the
  // line being typed: below it when there is room, otherwise above it. Rows
  // wrap, so the box never needs to be wider than the webview; it is clamped
  // inside the webview on every side.
  function positionSuggestions(el) {
    const box = els.suggest;
    const margin = 4;
    const gap = 2;
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;

    const rect = el.getBoundingClientRect();
    const caret = caretPosition(el, completion.start);
    const lineTop = Math.min(
      Math.max(rect.top + caret.top - el.scrollTop, rect.top),
      rect.bottom - caret.height,
    );
    const lineBottom = lineTop + caret.height;

    const width = Math.min(vw - 2 * margin, Math.max(rect.width, 260));
    const anchorLeft = rect.left + caret.left - el.scrollLeft;
    const left = Math.max(margin, Math.min(anchorLeft, vw - margin - width));

    box.style.width = `${width}px`;
    box.style.left = `${left}px`;
    box.style.maxHeight = "";
    const natural = box.offsetHeight;

    const below = vh - lineBottom - gap - margin;
    const above = lineTop - gap - margin;
    const placeBelow = below >= natural || below >= above;
    const available = placeBelow ? below : above;
    box.style.maxHeight = `${Math.max(48, Math.min(220, available))}px`;

    const height = box.offsetHeight;
    const top = placeBelow ? lineBottom + gap : lineTop - gap - height;
    box.style.top = `${Math.max(margin, top)}px`;
  }

  window.addEventListener("resize", hideSuggestions);

  function highlight(index) {
    const rows = els.suggest.querySelectorAll(".item");
    if (rows.length === 0) {
      return;
    }
    completion.index = (index + rows.length) % rows.length;
    rows.forEach((row, i) =>
      row.classList.toggle("active", i === completion.index),
    );
    rows[completion.index].scrollIntoView({ block: "nearest" });
  }

  function acceptSuggestion(index = completion.index) {
    const el = completion.el;
    const item = completion.items[index];
    if (!el || item === undefined) {
      return;
    }

    const accepted = item.endsWith("/") ? item : `${item} `;
    const text = el.value;
    const caret = el.selectionStart;
    const before = text.slice(0, completion.start);
    const after = text.slice(caret);
    const newValue = before + accepted + after;

    el.value = newValue;
    const newCaret = completion.start + accepted.length;
    el.focus();
    el.setSelectionRange(newCaret, newCaret);

    persist();
    hideSuggestions();
    renderBackdrop(editors.get(el));
    requestHighlightDebounced();

    // Choosing a folder should immediately offer its contents; files add a
    // separating space so the next token starts cleanly.
    if (item.endsWith("/")) {
      requestSuggestions(el);
    }
  }

  // --- Event wiring -------------------------------------------------------

  patternFields.forEach((el) => {
    el.addEventListener("input", () => {
      persistDebounced();
      requestSuggestionsDebounced(el);
      renderBackdrop(editors.get(el));
      requestHighlightDebounced();
    });

    // Enter runs the task; Shift+Enter inserts a newline. While the dropdown is
    // open, arrows navigate and Enter/Tab accept instead of running.
    el.addEventListener("keydown", (event) => {
      const open = !els.suggest.hidden && completion.items.length > 0;

      if (open && event.key === "ArrowDown") {
        event.preventDefault();
        highlight(completion.index + 1);
        return;
      }
      if (open && event.key === "ArrowUp") {
        event.preventDefault();
        highlight(completion.index - 1);
        return;
      }
      if (open && (event.key === "Enter" || event.key === "Tab")) {
        event.preventDefault();
        if (!event.repeat) {
          acceptSuggestion();
        }
        return;
      }
      if (open && event.key === "Escape") {
        event.preventDefault();
        hideSuggestions();
        return;
      }

      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        if (!event.repeat) {
          runFiles();
        }
      }
    });

    el.addEventListener("blur", () => {
      // Give a pending mousedown on a row a chance to fire first.
      setTimeout(hideSuggestions, 120);
    });

    // Keep the backdrop aligned when the textarea scrolls internally.
    el.addEventListener("scroll", () => {
      const editor = editors.get(el);
      if (editor && editor.backdrop) {
        editor.backdrop.scrollTop = el.scrollTop;
      }
    });
  });

  const divider = document.querySelector(".pattern-divider");
  let isResizing = false;

  if (divider) {
    divider.addEventListener("pointerdown", (event) => {
      isResizing = true;
      event.preventDefault();
      divider.setPointerCapture?.(event.pointerId);
    });
  }

  window.addEventListener("pointermove", (event) => {
    if (!isResizing || !els.patternPair) {
      return;
    }

    const rect = els.patternPair.getBoundingClientRect();
    const split = clamp(
      ((event.clientX - rect.left) / rect.width) * 100,
      25,
      75,
    );
    els.patternPair.style.setProperty("--pattern-split", `${split}%`);
  });

  window.addEventListener("pointerup", () => {
    isResizing = false;
  });

  [els.structure, els.diffFormat, els.files].forEach((el) => {
    el.addEventListener("change", persist);
  });
  els.files.addEventListener("change", () => {
    updateFileControlsVisibility();
    persist();
  });

  els.runBtn.addEventListener("click", () => {
    if (previewPending) {
      vscode.postMessage({ type: "applyPreview" });
      return;
    }
    if (!clipboardRunning) {
      vscode.postMessage({ type: "toggleClipboardWatcher" });
    }
    run();
  });
  els.watchBtn.addEventListener("click", () =>
    vscode.postMessage({ type: "toggleClipboardWatcher" }),
  );
  els.undoBtn.addEventListener("click", undo);
  els.redoBtn.addEventListener("click", redo);
  // The host owns the server; the button only asks and then shows its answer.
  els.mcpBtn.addEventListener("click", () =>
    vscode.postMessage({ type: "toggleMcp" }),
  );

  // Switching to another tab in the bottom panel fires a visibilitychange
  // before dynamic content is suspended — flush any debounced save so edits
  // typed right before the switch are never lost.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      persistDebounced.flush();
    }
  });

  window.addEventListener("message", (event) => {
    const message = event.data;

    if (message.type === "init") {
      const s = message.state;
      els.attach.value = s.attach ?? "";
      els.exclude.value = s.exclude ?? "";
      els.structure.checked = !!s.projectStructure;
      els.diffFormat.checked = !!s.diffFormat;
      els.files.checked = s.files !== undefined ? !!s.files : true;
      selectRunMode(s.runMode ?? "normal");
      showExcludeField = !!message.showExcludeField;
      updateFileControlsVisibility();
      els.warning.hidden = message.hasWorkspace;
      workspaceOpen = !!message.hasWorkspace;
      undoAvailable = !!message.canUndo;
      redoAvailable = !!message.canRedo;
      previewPending = !!message.previewPending;
      refreshActions();
      editors.forEach(renderBackdrop);
      if (message.hasWorkspace) {
        requestHighlight();
      }
      return;
    }

    if (message.type === "highlightResult") {
      if (message.requestId === highlightState.requestId) {
        highlightState.flags.attach = message.attach ?? [];
        highlightState.flags.exclude = message.exclude ?? [];
        editors.forEach(renderBackdrop);
      }
      return;
    }

    if (message.type === "mcpState") {
      els.mcpBtn.textContent = message.running ? "MCP: on" : "MCP: off";
      els.mcpBtn.setAttribute("aria-pressed", String(!!message.running));
      return;
    }

    if (message.type === "clipboardState") {
      clipboardRunning = !!message.running;
      refreshActions();
      return;
    }

    if (message.type === "suggestResult") {
      if (message.requestId === completion.requestId) {
        renderSuggestions(message.items);
      }
      return;
    }

    if (message.type === "moreContextProgress") {
      setStatus(`Searching… ${message.percent}%`);
      return;
    }

    if (message.type === "runProgress") {
      setStatus(message.text);
      return;
    }

    if (message.type === "runResult") {
      if (message.ok && message.filesOnly) {
        const filesDestination =
          message.copiedToClipboard && message.writtenToFile
            ? "Files copied to clipboard and written to file"
            : message.copiedToClipboard
              ? "Files copied to clipboard"
              : message.writtenToFile
                ? "Files written to file"
                : "Files read but not written anywhere (please enable Copy to clipboard or specify Output file path)";
        setStatus(
          `${filesDestination} (files only: no AI instructions or project struct). ${message.fileCount} file(s), ~${formatTokenCount(message.tokenCount)} token(s).`,
        );
        return;
      }
      if (message.ok) {
        const destinationStatus =
          message.copiedToClipboard && message.writtenToFile
            ? "Context copied to clipboard and written to file"
            : message.copiedToClipboard
              ? "Context copied to clipboard"
              : message.writtenToFile
                ? "Context written to file"
                : "Context generated but not written anywhere (please enable Copy to clipboard or specify Output file path)";

        const tokenSuffix =
          message.tokenCount !== undefined
            ? ` ~${formatTokenCount(message.tokenCount)} token(s).`
            : "";

        const structureSuffix =
          message.structureFileCount !== undefined
            ? ` ${message.structureFileCount} file(s) in Project struct.`
            : "";

        setStatus(
          message.searchCount === undefined
            ? message.fileCount === 0
              ? `${destinationStatus}. No files attached.${structureSuffix}${tokenSuffix}`
              : `${destinationStatus}. ${message.fileCount} file(s) attached.${structureSuffix}${tokenSuffix}`
            : `${destinationStatus}. ${message.fileCount} file(s) attached, ${message.searchCount} search(es) run, ${message.searchResultCount ?? 0} result(s) found.${structureSuffix}${tokenSuffix}`,
        );
      } else {
        setStatus(`Error: ${message.error}`, true);
      }
    }

    if (message.type === "executeResult") {
      setStatus(message.status, message.isError);
    }

    if (message.type === "undoResult") {
      if (message.ok) {
        setStatus(
          `Undone: ${message.modified} modified, ${message.created} created, ${message.deleted} deleted.`,
        );
      } else {
        setStatus(message.error, message.error !== "Nothing to undo.");
      }
    }

    if (message.type === "redoResult") {
      if (message.ok) {
        setStatus(
          `Redone: ${message.modified} modified, ${message.created} created, ${message.deleted} deleted.`,
        );
      } else {
        setStatus(message.error, message.error !== "Nothing to redo.");
      }
    }

    if (message.type === "previewState") {
      previewPending = !!message.pending;
      refreshActions();
      if (previewPending) {
        setStatus(
          'Click "Apply" to accept the changes. Close the preview to discard.',
        );
      } else if (
        els.status.textContent ===
        'Click "Apply" to accept the changes. Close the preview to discard.'
      ) {
        // The decision is over; the result message that follows owns the text.
        setStatus("");
      }
      return;
    }

    if (message.type === "undoRedoState") {
      undoAvailable = !!message.canUndo;
      redoAvailable = !!message.canRedo;
      refreshActions();
    }
  });

  // Tell the extension host our message listener is now attached. Posting
  // this earlier (e.g. right after acquireVsCodeApi) would defeat the
  // handshake: the host waits for this exact message before sending "init",
  // so it must only go out once we can actually receive the reply.
  vscode.postMessage({ type: "ready" });
})();
