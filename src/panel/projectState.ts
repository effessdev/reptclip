// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import type { FileSnapshot } from "../core/writeBlock";
import { STATE_DIR_NAME } from "../core/gitignoreScanner/types";
import { DEFAULT_RUN_MODE, parseRunMode } from "../core/context/runMode";
import { UiState, defaultUiState } from "../core/types";
import { projectKey } from "./projectKey";

/**
 * Everything ReptClip remembers about a project lives in the project's own
 * `.reptclip` folder, one file per concern:
 *
 *   ui-state.json      the panel's checkboxes and file patterns
 *   last-applied.json  hash of the last applied diff (the "already applied" guard)
 *   undo-redo.json     the undo/redo checkpoint stacks
 *
 * The folder is created by running "ReptClip: Initialize Project" from the
 * Command Palette (see `prepareStateFolder`). Until it exists, changes are
 * held in memory and are written out once it appears. With
 * `reptclip.storeProjectState` off nothing is read or written: state lasts
 * only until VS Code reloads.
 */
const UI_STATE_FILE = "ui-state.json";
const LAST_APPLIED_FILE = "last-applied.json";
const HISTORY_FILE = "undo-redo.json";

type Kind = "ui" | "lastApplied" | "history";

/** One checkpoint's worth of undo/redo state, as written to disk. */
export interface StoredCheckpoint {
  files: FileSnapshot[];
  fingerprint?: string;
}

/** The undo/redo stacks, as written to `undo-redo.json`. */
export interface StoredHistory {
  undo: StoredCheckpoint[];
  redo: StoredCheckpoint[];
}

interface Session {
  ui?: Partial<UiState>;
  /** undefined: not loaded yet; null: loaded, nothing remembered. */
  lastApplied?: string | null;
  /** undefined: not loaded yet; null: loaded, nothing remembered. */
  history?: StoredHistory | null;
  /** What still has to be written once the folder exists. */
  pending: Set<Kind>;
}

const sessions = new Map<string, Session>();
const queues = new Map<string, Promise<unknown>>();

function session(rootDir: string): Session {
  const key = projectKey(rootDir);
  let existing = sessions.get(key);
  if (!existing) {
    existing = { pending: new Set() };
    sessions.set(key, existing);
  }
  return existing;
}

/** Runs disk work for one project one task at a time, even after a failure. */
function serialized<T>(rootDir: string, task: () => Promise<T>): Promise<T> {
  const key = projectKey(rootDir);
  const run = (queues.get(key) ?? Promise.resolve()).then(task, task);
  queues.set(
    key,
    run.catch(() => undefined),
  );
  return run;
}

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isStorageEnabled(): boolean {
  return vscode.workspace
    .getConfiguration("reptclip")
    .get<boolean>("storeProjectState", true);
}

function stateDirPath(rootDir: string): string {
  return path.join(rootDir, STATE_DIR_NAME);
}

/**
 * Whether `.reptclip` exists as a real folder. A link is not accepted: writing
 * through it could leave the project.
 */
async function stateFolderExists(rootDir: string): Promise<boolean> {
  try {
    const info = await fs.lstat(stateDirPath(rootDir));
    return info.isDirectory();
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") {
      return false;
    }
    throw err;
  }
}

async function readJson(
  rootDir: string,
  name: string,
): Promise<unknown | undefined> {
  try {
    if (!(await stateFolderExists(rootDir))) {
      return undefined;
    }
    const text = await fs.readFile(
      path.join(stateDirPath(rootDir), name),
      "utf8",
    );
    return JSON.parse(text);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "ENOTDIR") {
      console.warn(`ReptClip: could not read ${STATE_DIR_NAME}/${name}.`, err);
    }
    return undefined;
  }
}

async function writeJson(
  rootDir: string,
  name: string,
  value: unknown,
): Promise<void> {
  const file = path.join(stateDirPath(rootDir), name);
  const temp = `${file}.${process.pid}.tmp`;
  try {
    await fs.writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    await fs.rename(temp, file);
  } catch (err) {
    await fs.rm(temp, { force: true }).catch(() => undefined);
    throw err;
  }
}

function parseUiState(value: unknown): Partial<UiState> | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  const parsed: Partial<UiState> = {};
  if (typeof raw.attach === "string") {
    parsed.attach = raw.attach;
  }
  if (typeof raw.exclude === "string") {
    parsed.exclude = raw.exclude;
  }
  // Parsed for backward compatibility with old saved state, but unused:
  // `loadProjectState` below always forces both of these to `true` now that
  // their checkboxes have been removed from the panel.
  if (typeof raw.projectStructure === "boolean") {
    parsed.projectStructure = raw.projectStructure;
  }
  if (typeof raw.diffFormat === "boolean") {
    parsed.diffFormat = raw.diffFormat;
  }
  if (typeof raw.files === "boolean") {
    parsed.files = raw.files;
  }
  if (
    raw.runMode === "strict" ||
    raw.runMode === "normal" ||
    raw.runMode === "lazy"
  ) {
    parsed.runMode = raw.runMode;
  }
  return parsed;
}

/** Whether a stored history has nothing worth keeping. */
function historyIsEmpty(history: StoredHistory | null | undefined): boolean {
  return !history || (history.undo.length === 0 && history.redo.length === 0);
}

/** Writes one kind of state to disk, or remembers it for when the folder exists. */
async function persistKind(
  rootDir: string,
  current: Session,
  kind: Kind,
): Promise<void> {
  if (!isStorageEnabled()) {
    return;
  }
  const name =
    kind === "ui"
      ? UI_STATE_FILE
      : kind === "lastApplied"
        ? LAST_APPLIED_FILE
        : HISTORY_FILE;
  try {
    if (!(await stateFolderExists(rootDir))) {
      if (
        (kind === "lastApplied" && !current.lastApplied) ||
        (kind === "history" && historyIsEmpty(current.history))
      ) {
        current.pending.delete(kind); // nothing on disk to clear
      } else {
        current.pending.add(kind);
      }
      return;
    }
    if (kind === "ui") {
      await writeJson(rootDir, name, current.ui ?? {});
    } else if (kind === "lastApplied") {
      if (current.lastApplied) {
        await writeJson(rootDir, name, { fingerprint: current.lastApplied });
      } else {
        await fs.rm(path.join(stateDirPath(rootDir), name), { force: true });
      }
    } else if (!historyIsEmpty(current.history)) {
      await writeJson(rootDir, name, current.history);
    } else {
      await fs.rm(path.join(stateDirPath(rootDir), name), { force: true });
    }
    current.pending.delete(kind);
  } catch (err) {
    current.pending.add(kind);
    throw new Error(
      `Could not save ${STATE_DIR_NAME}/${name}: ${describe(err)}`,
    );
  }
}

async function savedUiState(
  rootDir: string,
): Promise<Partial<UiState> | undefined> {
  const current = session(rootDir);
  if (current.ui) {
    return current.ui;
  }
  if (!isStorageEnabled()) {
    return undefined;
  }
  const parsed = parseUiState(await readJson(rootDir, UI_STATE_FILE));
  if (parsed && !current.ui) {
    current.ui = parsed;
  }
  return current.ui;
}

/**
 * The panel state for a project: what was saved, with the configured defaults
 * filling anything that is missing.
 */
export async function loadProjectState(rootDir: string): Promise<UiState> {
  const existing = await savedUiState(rootDir);
  const defaults = getConfiguredDefaultUiState();
  if (!existing) {
    return defaults;
  }
  return {
    attach: existing.attach ?? defaults.attach,
    exclude: existing.exclude ?? defaults.exclude,
    // Always on, regardless of what an old saved state may have: the
    // checkboxes that used to toggle these ("AI instructions", "Project
    // struct") were removed, with no way to turn either off.
    projectStructure: true,
    diffFormat: true,
    files: existing.files ?? defaults.files,
    runMode: existing.runMode ?? defaults.runMode,
  };
}

/**
 * Whether a project already has saved ReptClip state. Used to decide whether
 * a live configuration change should refresh the panel's displayed state —
 * only "new" projects (nothing saved yet) track the configured defaults.
 */
export async function hasSavedProjectState(rootDir: string): Promise<boolean> {
  return (await savedUiState(rootDir)) !== undefined;
}

/**
 * Builds the default UI state for a project with no saved state yet, using
 * the `reptclip.default*` settings where set and falling back to
 * `defaultUiState()` otherwise.
 */
export function getConfiguredDefaultUiState(): UiState {
  const config = vscode.workspace.getConfiguration("reptclip");
  const defaults = defaultUiState();
  return {
    ...defaults,
    attach: config.get<string>("defaultAttach", defaults.attach),
    exclude: config.get<string>("defaultExclude", defaults.exclude),
    // The `reptclip.defaultProjectStructure` and `reptclip.defaultDiffFormat`
    // settings were removed along with their checkboxes; both sections are
    // now always on, so these settings are no longer read.
    projectStructure: true,
    diffFormat: true,
    files: config.get<boolean>("defaultFiles", defaults.files),
    runMode: parseRunMode(
      config.get<string>("defaultRunMode", DEFAULT_RUN_MODE),
    ),
  };
}

/** Throws when the state could not be written to an existing `.reptclip`. */
export async function saveProjectState(
  rootDir: string,
  state: UiState,
): Promise<void> {
  const current = session(rootDir);
  current.ui = state;
  await serialized(rootDir, () => persistKind(rootDir, current, "ui"));
}

/**
 * Fingerprint of the last diff applied to a project, so the "already applied"
 * guard survives a VS Code restart. Only the most recent apply per project is
 * remembered; the panel asks for confirmation before re-applying it.
 */
export async function loadLastAppliedFingerprint(
  rootDir: string,
): Promise<string | undefined> {
  const current = session(rootDir);
  if (current.lastApplied !== undefined) {
    return current.lastApplied ?? undefined;
  }
  if (!isStorageEnabled()) {
    return undefined;
  }
  const parsed = await readJson(rootDir, LAST_APPLIED_FILE);
  const fingerprint =
    typeof parsed === "object" &&
    parsed !== null &&
    typeof (parsed as Record<string, unknown>).fingerprint === "string"
      ? ((parsed as Record<string, unknown>).fingerprint as string)
      : undefined;
  if (current.lastApplied === undefined) {
    current.lastApplied = fingerprint ?? null;
  }
  return current.lastApplied ?? undefined;
}

export async function saveLastAppliedFingerprint(
  rootDir: string,
  fingerprint: string,
): Promise<void> {
  const current = session(rootDir);
  current.lastApplied = fingerprint;
  await serialized(rootDir, () => persistKind(rootDir, current, "lastApplied"));
}

/**
 * Forgets the last applied diff for a project. Undo puts the files back to the
 * state before that diff, so the guard must not warn about a diff that is no
 * longer applied; redo restores the fingerprint from its checkpoint.
 */
export async function clearLastAppliedFingerprint(
  rootDir: string,
): Promise<void> {
  const current = session(rootDir);
  current.lastApplied = null;
  await serialized(rootDir, () => persistKind(rootDir, current, "lastApplied"));
}

function parseFileSnapshot(value: unknown): FileSnapshot | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.relPath !== "string") {
    return undefined;
  }
  return {
    relPath: raw.relPath,
    before: typeof raw.before === "string" ? raw.before : undefined,
    after: typeof raw.after === "string" ? raw.after : undefined,
    unsaved: typeof raw.unsaved === "boolean" ? raw.unsaved : undefined,
    diskAtFailure:
      typeof raw.diskAtFailure === "string" ? raw.diskAtFailure : undefined,
  };
}

function parseStoredCheckpoint(value: unknown): StoredCheckpoint | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.files)) {
    return undefined;
  }
  const files: FileSnapshot[] = [];
  for (const entry of raw.files) {
    const parsed = parseFileSnapshot(entry);
    if (parsed) {
      files.push(parsed);
    }
  }
  return {
    files,
    fingerprint:
      typeof raw.fingerprint === "string" ? raw.fingerprint : undefined,
  };
}

function parseStoredHistory(value: unknown): StoredHistory | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  const parseList = (list: unknown): StoredCheckpoint[] =>
    Array.isArray(list)
      ? list
          .map(parseStoredCheckpoint)
          .filter((entry): entry is StoredCheckpoint => entry !== undefined)
      : [];
  return { undo: parseList(raw.undo), redo: parseList(raw.redo) };
}

/**
 * The project's persisted undo/redo stacks, if any. `undefined` means nothing
 * is saved (a new project, storage turned off, or no `.reptclip` yet).
 */
export async function loadCheckpointHistory(
  rootDir: string,
): Promise<StoredHistory | undefined> {
  const current = session(rootDir);
  if (current.history !== undefined) {
    return current.history ?? undefined;
  }
  if (!isStorageEnabled()) {
    return undefined;
  }
  const parsed = parseStoredHistory(await readJson(rootDir, HISTORY_FILE));
  if (current.history === undefined) {
    current.history = parsed ?? null;
  }
  return current.history ?? undefined;
}

/**
 * Saves the project's undo/redo stacks. Held in memory until `.reptclip`
 * exists, exactly like the panel state and the last-applied fingerprint.
 */
export async function saveCheckpointHistory(
  rootDir: string,
  history: StoredHistory,
): Promise<void> {
  const current = session(rootDir);
  current.history = history;
  await serialized(rootDir, () => persistKind(rootDir, current, "history"));
}

/**
 * Creates `.reptclip` (called right after a write block landed) and writes out
 * everything that was held in memory until now.
 */
export async function prepareStateFolder(rootDir: string): Promise<void> {
  await serialized(rootDir, async () => {
    try {
      await fs.mkdir(stateDirPath(rootDir));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
        throw err;
      }
    }
    if (!(await stateFolderExists(rootDir))) {
      throw new Error(`${STATE_DIR_NAME} exists but is not a folder.`);
    }
    const current = session(rootDir);
    for (const kind of [...current.pending]) {
      await persistKind(rootDir, current, kind);
    }
  });
}
