// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Adds ReptClip to the config file of a desktop AI app, so the user does not
 * have to find and edit JSON by hand. The file belongs to another program, so
 * the rule is: change only our own entry, and if anything looks unexpected,
 * change nothing.
 */

import * as fs from "fs/promises";
import * as path from "path";

export type ClientApp = "claude-desktop" | "cursor";

export interface MachineInfo {
  platform: NodeJS.Platform;
  home: string;
  env: Record<string, string | undefined>;
}

export const SERVER_NAME = "reptclip";

async function isDirectory(dir: string): Promise<boolean> {
  try {
    return (await fs.stat(dir)).isDirectory();
  } catch {
    return false;
  }
}

/** Claude Desktop from the Microsoft Store keeps its own private `AppData`. */
async function windowsStoreFolders(localAppData: string): Promise<string[]> {
  const packages = path.join(localAppData, "Packages");
  const names = await fs.readdir(packages).catch(() => [] as string[]);
  return names
    .filter((name) => name.startsWith("Claude_"))
    .map((name) =>
      path.join(packages, name, "LocalCache", "Roaming", "Claude"),
    );
}

/**
 * Config files to update, one per installation found. Empty means the app
 * does not seem to be installed (or has never been opened).
 */
export async function findConfigFiles(
  app: ClientApp,
  machine: MachineInfo,
): Promise<string[]> {
  const { platform, home, env } = machine;
  if (app === "cursor") {
    const dir = path.join(home, ".cursor");
    return (await isDirectory(dir)) ? [path.join(dir, "mcp.json")] : [];
  }
  let folders: string[];
  if (platform === "win32") {
    const roaming = env.APPDATA ?? path.join(home, "AppData", "Roaming");
    const local = env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
    folders = [
      path.join(roaming, "Claude"),
      ...(await windowsStoreFolders(local)),
    ];
  } else if (platform === "darwin") {
    folders = [path.join(home, "Library", "Application Support", "Claude")];
  } else {
    folders = [path.join(home, ".config", "Claude")];
  }
  const files: string[] = [];
  for (const folder of folders) {
    if (await isDirectory(folder)) {
      files.push(path.join(folder, "claude_desktop_config.json"));
    }
  }
  return files;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readText(file: string): Promise<string | undefined> {
  try {
    return await fs.readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined;
    }
    throw err;
  }
}

/** The file's new text, or a thrown error that explains why it was left alone. */
function withServer(
  file: string,
  text: string | undefined,
  entry: object,
): string {
  // Windows editors may save a byte-order mark, which JSON.parse rejects.
  const source = (text ?? "").replace(/^﻿/, "").trim();
  let config: unknown = {};
  if (source) {
    try {
      config = JSON.parse(source);
    } catch {
      throw new Error(`${file} is not valid JSON, so it was not changed.`);
    }
  }
  const servers = isObject(config) ? (config.mcpServers ?? {}) : undefined;
  if (!isObject(config) || !isObject(servers)) {
    throw new Error(`${file} has an unexpected layout, so it was not changed.`);
  }
  config.mcpServers = { ...servers, [SERVER_NAME]: entry };
  return `${JSON.stringify(config, null, 2)}\n`;
}

/**
 * Adds or replaces the `reptclip` server in every file. All files are checked
 * before the first one is written, and an existing file is backed up next to
 * itself as `<name>.reptclip-backup`.
 */
export async function addServerToConfigs(
  files: readonly string[],
  entry: object,
): Promise<void> {
  const plans = [];
  for (const file of files) {
    const before = await readText(file);
    plans.push({ file, before, after: withServer(file, before, entry) });
  }
  for (const { file, before, after } of plans) {
    if (before !== undefined) {
      await fs.writeFile(`${file}.reptclip-backup`, before, { mode: 0o600 });
    }
    // Write beside the target, then rename, so a crash cannot leave half a file.
    const temp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(temp, after, { mode: 0o600 });
    await fs.rename(temp, file);
  }
}

/** Public HTTPS address of a tunnel, or `undefined` if it is not usable. */
export function tunnelHost(input: string): string | undefined {
  try {
    const url = new URL(input.trim());
    return url.protocol === "https:" ? url.host.toLowerCase() : undefined;
  } catch {
    return undefined;
  }
}
