// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as fs from "fs/promises";
import * as path from "path";

/**
 * Writes `content` to `outputPath`. An empty/blank `outputPath` is treated
 * as "don't write a file".
 *
 * The setting documents a workspace-relative path, so the resolved file must
 * stay inside the project: a relative path is joined to the root, an absolute
 * path is accepted only when it is already inside it, and anything that
 * resolves outside is refused. Without that, a workspace `.vscode/settings.json`
 * could point the panel at a file in the user's home and overwrite it on the
 * next Context click.
 */
export async function writeOutputFile(
  rootDir: string,
  outputPath: string,
  content: string,
): Promise<void> {
  const trimmed = outputPath.trim();
  if (!trimmed) {
    return;
  }

  const root = path.resolve(rootDir);
  const resolved = path.resolve(root, trimmed);
  const relative = path.relative(root, resolved);
  if (
    relative === "" ||
    relative.startsWith("..") ||
    path.isAbsolute(relative)
  ) {
    throw new Error(
      `Output file must stay inside the workspace: ${outputPath}`,
    );
  }

  // The lexical path is inside, but a directory on the way can be a link out.
  // Resolve the deepest existing ancestor and judge what the write will touch.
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
        throw new Error(
          `Output file must stay inside the workspace: ${outputPath}`,
        );
      }
      trailing.unshift(path.basename(probe));
      probe = parent;
      continue;
    }
    const target = trailing.length ? path.resolve(real, ...trailing) : real;
    const rel = path.relative(rootReal, target);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      throw new Error(
        `Output file must stay inside the workspace: ${outputPath}`,
      );
    }
    break;
  }

  await fs.mkdir(path.dirname(resolved), { recursive: true });
  await fs.writeFile(resolved, content, "utf8");
}
