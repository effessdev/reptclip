// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import { UiState, defaultUiState } from "../core/types";

const STORAGE_KEY = "reptclip.projectStates";
const LAST_APPLIED_KEY = "reptclip.lastAppliedDiffs";

type ProjectStateMap = Record<string, UiState>;
type FingerprintMap = Record<string, string>;

/**
 * State is keyed by the project's absolute filesystem path (not VS Code's
 * workspace identity), so it stays correct regardless of how a folder is
 * opened — standalone, as part of a multi-root workspace, etc. — and
 * persists across sessions via globalState.
 */
export function loadProjectState(
  context: vscode.ExtensionContext,
  rootDir: string,
): UiState {
  const all = context.globalState.get<ProjectStateMap>(STORAGE_KEY, {});
  const existing = all[normalize(rootDir)];
  const defaults = getConfiguredDefaultUiState();
  if (!existing) {
    return defaults;
  }
  return {
    attach: existing.attach ?? defaults.attach,
    exclude: existing.exclude ?? defaults.exclude,
    projectStructure: existing.projectStructure ?? defaults.projectStructure,
    diffFormat: existing.diffFormat ?? defaults.diffFormat,
    files: existing.files ?? defaults.files,
  };
}

/**
 * Whether a project already has saved ReptClip state. Used to decide whether
 * a live configuration change should refresh the panel's displayed state —
 * only "new" projects (nothing saved yet) track the configured defaults.
 */
export function hasSavedProjectState(
  context: vscode.ExtensionContext,
  rootDir: string,
): boolean {
  const all = context.globalState.get<ProjectStateMap>(STORAGE_KEY, {});
  return normalize(rootDir) in all;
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
    projectStructure: config.get<boolean>(
      "defaultProjectStructure",
      defaults.projectStructure,
    ),
    diffFormat: config.get<boolean>("defaultDiffFormat", defaults.diffFormat),
    files: config.get<boolean>("defaultFiles", defaults.files),
  };
}

export async function saveProjectState(
  context: vscode.ExtensionContext,
  rootDir: string,
  state: UiState,
): Promise<void> {
  const all = context.globalState.get<ProjectStateMap>(STORAGE_KEY, {});
  all[normalize(rootDir)] = state;
  await context.globalState.update(STORAGE_KEY, all);
}

function normalize(rootDir: string): string {
  // Keep a stable key regardless of trailing slash differences. Case is NOT
  // folded: settings saved by an earlier version are keyed by the path as the
  // user opened it, and a canonicalised key would lose them (see the
  // "saved state stays keyed by the workspace path as opened" test). The
  // in-memory retry map folds case on Windows; persisted state must not.
  return rootDir.replace(/[\\/]+$/, "");
}

/**
 * Fingerprint of the last diff applied to a project, persisted globally
 * (keyed by workspace root) so the "already applied" guard survives a VS Code
 * restart. Only the most recent apply per project is remembered; the panel
 * asks for confirmation before re-applying the remembered diff.
 */
export function loadLastAppliedFingerprint(
  context: vscode.ExtensionContext,
  rootDir: string,
): string | undefined {
  const all = context.globalState.get<FingerprintMap>(LAST_APPLIED_KEY, {});
  return all[normalize(rootDir)];
}

export async function saveLastAppliedFingerprint(
  context: vscode.ExtensionContext,
  rootDir: string,
  fingerprint: string,
): Promise<void> {
  const all = context.globalState.get<FingerprintMap>(LAST_APPLIED_KEY, {});
  all[normalize(rootDir)] = fingerprint;
  await context.globalState.update(LAST_APPLIED_KEY, all);
}

/**
 * Forgets the last applied diff for a project. Undo puts the files back to the
 * state before that diff, so the guard must not warn about a diff that is no
 * longer applied; redo restores the fingerprint from its checkpoint.
 */
export async function clearLastAppliedFingerprint(
  context: vscode.ExtensionContext,
  rootDir: string,
): Promise<void> {
  const all = context.globalState.get<FingerprintMap>(LAST_APPLIED_KEY, {});
  if (!(normalize(rootDir) in all)) {
    return;
  }
  delete all[normalize(rootDir)];
  await context.globalState.update(LAST_APPLIED_KEY, all);
}
