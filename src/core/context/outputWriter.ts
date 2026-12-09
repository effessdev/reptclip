// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as fs from "fs/promises";
import * as path from "path";

/** The shape of `WorkspaceConfiguration.inspect` the policy needs. */
export interface ConfigurationInspection {
  globalValue?: string;
  workspaceValue?: string;
  workspaceFolderValue?: string;
}

export interface OutputWritePolicy {
  /**
   * Whether the path may leave the workspace. Only a value the user set
   * themselves gets this; a workspace setting must not redirect a write.
   */
  allowOutside: boolean;
  /** The effective value came from workspace settings. */
  fromWorkspace: boolean;
}

/**
 * Decides how far the output path may go, from the setting's provenance.
 *
 * A user who sets `reptclip.outputFile` in their own settings may point it at
 * the Downloads folder — that is the reason the path is allowed outside at
 * all. A workspace `.vscode/settings.json` travels with a repository, so its
 * value may only write inside the project: otherwise a clone could overwrite a
 * file in the user's home on the next Context click. A workspace value that is
 * identical to the user's global value is the user's own choice, not an
 * override.
 */
export function outputWritePolicy(
  value: string,
  inspected: ConfigurationInspection | undefined,
): OutputWritePolicy {
  if (!value.trim()) {
    return { allowOutside: false, fromWorkspace: false };
  }
  const workspaceValue =
    inspected?.workspaceFolderValue ?? inspected?.workspaceValue;
  const fromWorkspace =
    workspaceValue !== undefined && workspaceValue !== inspected?.globalValue;
  return { allowOutside: !fromWorkspace, fromWorkspace };
}

export interface OutputWriteOptions {
  allowOutside?: boolean;
  fromWorkspace?: boolean;
}

/** True when a path relative to the root leaves it. */
function escapesRoot(relative: string): boolean {
  return (
    relative === ".." ||
    relative.startsWith(".." + path.sep) ||
    path.isAbsolute(relative)
  );
}

/**
 * Writes `content` to `outputPath`. An empty/blank `outputPath` is treated
 * as "don't write a file".
 *
 * A user-provided path may be outside the workspace (`allowOutside`); a
 * workspace-provided one may not. Outside paths are a deliberate convenience:
 * the author of the setting points it at the Downloads folder to drag the
 * context into a chatbot. Do not forbid them outright — this guard is about
 * provenance, not about the workspace boundary for its own sake. When the
 * write must stay inside, a relative path is joined to the root, an absolute
 * path is accepted only when it is already inside, and the deepest existing
 * ancestor is realpath'd so a directory link cannot redirect the write outside
 * either.
 */
export async function writeOutputFile(
  rootDir: string,
  outputPath: string,
  content: string,
  options: OutputWriteOptions = {},
): Promise<void> {
  const trimmed = outputPath.trim();
  if (!trimmed) {
    return;
  }

  const outsideMessage = options.fromWorkspace
    ? "The output file is set by workspace settings and points outside the project. Set `reptclip.outputFile` in your user settings to write outside the workspace."
    : `Output file must stay inside the workspace: ${outputPath}`;

  const root = path.resolve(rootDir);
  const resolved = path.resolve(root, trimmed);

  if (!options.allowOutside) {
    const relative = path.relative(root, resolved);
    if (relative === "" || escapesRoot(relative)) {
      throw new Error(outsideMessage);
    }

    // The lexical path is inside, but a directory on the way can be a link
    // out. Resolve the deepest existing ancestor and judge what the write
    // will touch.
    const rootReal = await fs.realpath(root).catch(() => undefined);
    if (rootReal === undefined) {
      throw new Error(
        `Output file cannot be resolved: ${outputPath} (workspace root is not readable)`,
      );
    }
    let probe = path.dirname(resolved);
    const trailing: string[] = [];
    for (;;) {
      let real: string | undefined;
      try {
        real = await fs.realpath(probe);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
          throw new Error(
            `Output file cannot be resolved: ${outputPath} (${(err as Error).message})`,
          );
        }
        const parent = path.dirname(probe);
        if (parent === probe) {
          throw new Error(outsideMessage);
        }
        trailing.unshift(path.basename(probe));
        probe = parent;
        continue;
      }
      const target = trailing.length ? path.resolve(real, ...trailing) : real;
      const rel = path.relative(rootReal, target);
      if (escapesRoot(rel)) {
        throw new Error(outsideMessage);
      }
      break;
    }

    // The final component may itself be a link: `out.md -> ../victim.md`
    // passes the parent check, and `writeFile` would follow it. A dangling
    // link is refused too — writing through it creates the target.
    const fileInfo = await fs.lstat(resolved).catch(() => undefined);
    if (fileInfo?.isSymbolicLink()) {
      const target = await fs.realpath(resolved).catch(() => undefined);
      if (
        target === undefined ||
        escapesRoot(path.relative(rootReal, target))
      ) {
        throw new Error(outsideMessage);
      }
    }
  }

  await fs.mkdir(path.dirname(resolved), { recursive: true });
  await fs.writeFile(resolved, content, "utf8");
}
