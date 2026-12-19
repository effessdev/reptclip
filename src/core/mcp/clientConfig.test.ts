// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import {
  addServerToConfigs,
  findConfigFiles,
  tunnelHost,
} from "./clientConfig";

const tempDir = () => fs.mkdtemp(path.join(os.tmpdir(), "reptclip-client-"));
const readJson = async (file: string) =>
  JSON.parse(await fs.readFile(file, "utf8"));

test("other servers and settings survive, and a backup is kept", async () => {
  const file = path.join(await tempDir(), "config.json");
  const original = '﻿{"theme":"dark","mcpServers":{"other":{"command":"x"}}}';
  await fs.writeFile(file, original);
  await addServerToConfigs([file], { command: "node" });
  assert.deepEqual(await readJson(file), {
    theme: "dark",
    mcpServers: { other: { command: "x" }, reptclip: { command: "node" } },
  });
  assert.equal(await fs.readFile(`${file}.reptclip-backup`, "utf8"), original);
});

test("a missing or empty file is created", async () => {
  const dir = await tempDir();
  const missing = path.join(dir, "a.json");
  const empty = path.join(dir, "b.json");
  await fs.writeFile(empty, "  \n");
  await addServerToConfigs([missing, empty], { url: "u" });
  for (const file of [missing, empty]) {
    assert.deepEqual(await readJson(file), {
      mcpServers: { reptclip: { url: "u" } },
    });
  }
});

test("one unreadable layout stops every write", async () => {
  const dir = await tempDir();
  const good = path.join(dir, "good.json");
  const bad = path.join(dir, "bad.json");
  for (const broken of ["{ nope", "[]", '{"mcpServers":[]}']) {
    await fs.writeFile(good, "{}");
    await fs.writeFile(bad, broken);
    await assert.rejects(addServerToConfigs([good, bad], {}), /not changed/);
    assert.equal(await fs.readFile(good, "utf8"), "{}");
    assert.equal(await fs.readFile(bad, "utf8"), broken);
  }
});

test("both Windows installs of Claude Desktop are found", async () => {
  const home = await tempDir();
  const env = {
    APPDATA: path.join(home, "Roaming"),
    LOCALAPPDATA: path.join(home, "Local"),
  };
  const machine = { platform: "win32" as const, home, env };
  assert.deepEqual(await findConfigFiles("claude-desktop", machine), []);

  const plain = path.join(env.APPDATA, "Claude");
  const store = path.join(
    env.LOCALAPPDATA,
    "Packages",
    "Claude_abc",
    "LocalCache",
    "Roaming",
    "Claude",
  );
  await fs.mkdir(plain, { recursive: true });
  await fs.mkdir(store, { recursive: true });
  assert.deepEqual(
    await findConfigFiles("claude-desktop", machine),
    [plain, store].map((d) => path.join(d, "claude_desktop_config.json")),
  );
});

test("only an https address is accepted as a tunnel", () => {
  assert.equal(
    tunnelHost(" https://A-b.trycloudflare.com/ "),
    "a-b.trycloudflare.com",
  );
  assert.equal(tunnelHost("http://example.com"), undefined);
  assert.equal(tunnelHost("example.com"), undefined);
});
