// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Module from "node:module";

/**
 * Tests for the `.reptclip` project storage on its own, without the panel.
 */

const originalLoad = (Module as any)._load;
const overrides = new Map<string, unknown>();

const fakeVscode = {
  workspace: {
    getConfiguration: () => ({
      get: (key: string, fallback: unknown) =>
        overrides.has(key) ? overrides.get(key) : fallback,
    }),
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

test.beforeEach(() => {
  overrides.clear();
});

test.after(() => {
  (Module as any)._load = originalLoad;
});

const projectState =
  require("./projectState") as typeof import("./projectState");
const { addStateIgnoreEntry } =
  require("../core/writeBlock/stateFolder") as typeof import("../core/writeBlock/stateFolder");
const { defaultUiState } =
  require("../core/types") as typeof import("../core/types");

const makeRoot = (prefix: string) => fs.mkdtemp(path.join(os.tmpdir(), prefix));

const exists = (target: string) =>
  fs.access(target).then(
    () => true,
    () => false,
  );

const sample = {
  attach: "src/**",
  exclude: "dist/**",
  projectStructure: false,
  diffFormat: false,
  files: true,
  runMode: "lazy" as const,
};

// `loadProjectState` always forces these two on now, regardless of what's
// saved on disk (their checkboxes were removed from the panel) — so reading
// `sample` back is expected to differ from what was written in exactly these
// two fields.
const loadedSample = { ...sample, projectStructure: true, diffFormat: true };

test("the context detail mode is read from ui-state.json, and an unknown one is ignored", async () => {
  const lazyRoot = await makeRoot("reptclip-ps-mode-lazy-");
  await fs.mkdir(path.join(lazyRoot, ".reptclip"));
  await fs.writeFile(
    path.join(lazyRoot, ".reptclip", "ui-state.json"),
    JSON.stringify({ attach: "a", runMode: "lazy" }),
  );
  assert.equal((await projectState.loadProjectState(lazyRoot)).runMode, "lazy");

  const badRoot = await makeRoot("reptclip-ps-mode-bad-");
  await fs.mkdir(path.join(badRoot, ".reptclip"));
  await fs.writeFile(
    path.join(badRoot, ".reptclip", "ui-state.json"),
    JSON.stringify({ attach: "a", runMode: "fast" }),
  );
  assert.equal(
    (await projectState.loadProjectState(badRoot)).runMode,
    defaultUiState().runMode,
  );
});

test("a corrupt ui-state.json falls back to the defaults", async () => {
  const root = await makeRoot("reptclip-ps-corrupt-");
  await fs.mkdir(path.join(root, ".reptclip"));
  await fs.writeFile(
    path.join(root, ".reptclip", "ui-state.json"),
    "{not json",
  );

  assert.deepEqual(await projectState.loadProjectState(root), defaultUiState());
  assert.equal(await projectState.hasSavedProjectState(root), false);
});

test("a partial ui-state.json keeps valid fields and defaults the rest", async () => {
  const root = await makeRoot("reptclip-ps-partial-");
  await fs.mkdir(path.join(root, ".reptclip"));
  await fs.writeFile(
    path.join(root, ".reptclip", "ui-state.json"),
    JSON.stringify({ attach: "src/**", files: "yes", diffFormat: false }),
  );

  const loaded = await projectState.loadProjectState(root);
  assert.equal(loaded.attach, "src/**");
  // Always forced on now, regardless of the saved `false` value.
  assert.equal(loaded.diffFormat, true);
  assert.equal(loaded.files, defaultUiState().files);
});

test("state saved before .reptclip exists is flushed when the folder is created", async () => {
  const root = await makeRoot("reptclip-ps-flush-");

  await projectState.saveProjectState(root, sample);
  await projectState.saveLastAppliedFingerprint(root, "abc123");
  assert.equal(await exists(path.join(root, ".reptclip")), false);

  await projectState.prepareStateFolder(root);

  assert.equal(await exists(path.join(root, ".reptclip")), true);
  assert.deepEqual(
    JSON.parse(
      await fs.readFile(path.join(root, ".reptclip", "ui-state.json"), "utf8"),
    ),
    sample,
  );
  assert.deepEqual(
    JSON.parse(
      await fs.readFile(
        path.join(root, ".reptclip", "last-applied.json"),
        "utf8",
      ),
    ),
    { fingerprint: "abc123" },
  );
});

test("saved state is read back from disk by a fresh session", async () => {
  const root = await makeRoot("reptclip-ps-reload-");
  await fs.mkdir(path.join(root, ".reptclip"));
  await fs.writeFile(
    path.join(root, ".reptclip", "ui-state.json"),
    JSON.stringify(sample),
  );
  await fs.writeFile(
    path.join(root, ".reptclip", "last-applied.json"),
    JSON.stringify({ fingerprint: "from-disk" }),
  );

  assert.deepEqual(await projectState.loadProjectState(root), loadedSample);
  assert.equal(await projectState.hasSavedProjectState(root), true);
  assert.equal(
    await projectState.loadLastAppliedFingerprint(root),
    "from-disk",
  );
});

test("clearing the fingerprint removes last-applied.json", async () => {
  const root = await makeRoot("reptclip-ps-clear-");
  await projectState.prepareStateFolder(root);
  await projectState.saveLastAppliedFingerprint(root, "abc");
  const file = path.join(root, ".reptclip", "last-applied.json");
  assert.equal(await exists(file), true);

  await projectState.clearLastAppliedFingerprint(root);

  assert.equal(await exists(file), false);
  assert.equal(await projectState.loadLastAppliedFingerprint(root), undefined);
});

test("a .reptclip that is a file is refused", async () => {
  const root = await makeRoot("reptclip-ps-file-");
  await fs.writeFile(path.join(root, ".reptclip"), "not a folder");

  await assert.rejects(
    () => projectState.prepareStateFolder(root),
    /not a folder/,
  );
  assert.equal(
    await fs.readFile(path.join(root, ".reptclip"), "utf8"),
    "not a folder",
  );
});

test("a .reptclip that is a link is refused", async (t) => {
  const root = await makeRoot("reptclip-ps-link-");
  const outside = await makeRoot("reptclip-ps-outside-");
  try {
    await fs.symlink(
      outside,
      path.join(root, ".reptclip"),
      process.platform === "win32" ? "junction" : "dir",
    );
  } catch {
    t.skip("this environment cannot create a directory link");
    return;
  }

  await assert.rejects(
    () => projectState.prepareStateFolder(root),
    /not a folder/,
  );
  assert.deepEqual(await fs.readdir(outside), []);
});

test("addStateIgnoreEntry creates a commented entry in a new .gitignore", async () => {
  const root = await makeRoot("reptclip-ps-ignore-new-");

  assert.equal(await addStateIgnoreEntry(root), true);

  const gitignore = await fs.readFile(path.join(root, ".gitignore"), "utf8");
  assert.match(gitignore, /^# ReptClip/m);
  assert.match(gitignore, /^\.reptclip\/$/m);
});

test("addStateIgnoreEntry preserves an existing .reptclip ignore rule", async () => {
  const root = await makeRoot("reptclip-ps-ignore-existing-");
  const original = "node_modules/\n.reptclip/\n";
  await fs.writeFile(path.join(root, ".gitignore"), original, "utf8");

  assert.equal(await addStateIgnoreEntry(root), false);
  assert.equal(
    await fs.readFile(path.join(root, ".gitignore"), "utf8"),
    original,
  );
});

test("addStateIgnoreEntry appends its entry without replacing existing rules", async () => {
  const root = await makeRoot("reptclip-ps-ignore-append-");
  await fs.writeFile(path.join(root, ".gitignore"), "node_modules/", "utf8");

  assert.equal(await addStateIgnoreEntry(root), true);

  const gitignore = await fs.readFile(path.join(root, ".gitignore"), "utf8");
  assert.ok(gitignore.startsWith("node_modules/\n\n# ReptClip"), gitignore);
  assert.ok(gitignore.endsWith("\n.reptclip/\n"), gitignore);
});

test("with storeProjectState off nothing is read or written", async () => {
  const root = await makeRoot("reptclip-ps-off-");
  await fs.mkdir(path.join(root, ".reptclip"));
  await fs.writeFile(
    path.join(root, ".reptclip", "ui-state.json"),
    JSON.stringify({ attach: "from-disk" }),
  );
  overrides.set("storeProjectState", false);

  assert.deepEqual(await projectState.loadProjectState(root), defaultUiState());

  // Changes live in memory for the session only.
  await projectState.saveProjectState(root, sample);
  await projectState.saveLastAppliedFingerprint(root, "memory-only");
  assert.deepEqual(await projectState.loadProjectState(root), loadedSample);
  assert.equal(
    await projectState.loadLastAppliedFingerprint(root),
    "memory-only",
  );

  assert.equal(
    await fs.readFile(path.join(root, ".reptclip", "ui-state.json"), "utf8"),
    JSON.stringify({ attach: "from-disk" }),
  );
  assert.equal(
    await exists(path.join(root, ".reptclip", "last-applied.json")),
    false,
  );
});
