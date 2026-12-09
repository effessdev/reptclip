// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as fs from "fs/promises";
import * as path from "path";
import { inheritedLevels } from "./levels";
import { detectIgnoreCase, readIgnoreFile } from "./repository";
import { hiddenSegment, PROTECTION_FILE } from "./types";
import type {
  EmbedVerdict,
  IgnoreSources,
  ReincludeBases,
  ScannerOptions,
} from "./types";
import { makeLevel, verdictOf } from "./verdict";
import { combinedVerdict } from "./override";

/** Names the ignore file(s) that excluded a path, for the panel message. */
function ignoreReason(gitIgnored: boolean, clipIgnored: boolean): string {
  if (gitIgnored && clipIgnored) {
    return "ignored by .gitignore and .reptclipignore";
  }
  return clipIgnored ? "ignored by .reptclipignore" : "ignored by .gitignore";
}

/**
 * Builds the single chokepoint that decides whether a relative path may be
 * embedded in generated context. Every read that feeds the Markdown output
 * goes through it, so ignored files can never slip in — no matter which
 * feature asked for them.
 *
 * The rules are exactly the ones the full-tree scan applies: layered,
 * per-directory `.gitignore` evaluation (root rules down to the file's own
 * directory, via the `ignore` package) plus the unconditional `.git`
 * exclusion. Since it consults the same `.gitignore` files (cached per
 * directory across calls), anything `collectNonIgnoredFiles` would have
 * listed passes here and anything it skipped does not.
 *
 * Absolute paths and anything resolving outside `rootDir` are rejected too, so
 * a hand-written or chatbot-generated list can't reach the filesystem beyond
 * the project.
 */
export function createEmbeddingGuard(
  rootDir: string,
  options: ScannerOptions = {},
): (
  relPath: string,
  options?: { isDirectory?: boolean },
) => Promise<EmbedVerdict> {
  const overrideGitignore = options.overrideGitignore === true;
  const rootNorm = path.normalize(rootDir);
  const rootRealPromise = fs.realpath(rootNorm).catch(() => undefined);
  const levelsCache = new Map<string, Promise<IgnoreSources>>();
  // All path rules are evaluated against the real directory, so a workspace
  // opened through a junction still sees the repository's ignore levels.
  let rootBase = rootNorm;
  const settings = rootRealPromise.then(async (real) => {
    rootBase = real ?? rootNorm;
    const ignorecase = await detectIgnoreCase(rootBase);
    const { levels, bases, excluded } = await inheritedLevels(
      rootBase,
      ignorecase,
      overrideGitignore,
    );
    return { levels, bases, ignorecase, excluded };
  });

  // Levels for `dirAbs`, inherited from its ancestors and extended by its own
  // ignore files when present. Memoized per directory, so checking many files
  // in one folder reads that folder's files once.
  const levelsFor = (dirAbs: string): Promise<IgnoreSources> => {
    const key = path.normalize(dirAbs);
    const cached = levelsCache.get(key);
    if (cached) {
      return cached;
    }

    const pending = (async () => {
      const { levels, ignorecase } = await settings;
      const parent = path.dirname(key);
      const inherited =
        key === rootBase || parent === key ? levels : await levelsFor(parent);
      const git = await readIgnoreFile(path.join(key, ".gitignore"));
      const clip = await readIgnoreFile(path.join(key, PROTECTION_FILE));
      if (git === null && clip === null) {
        return inherited;
      }
      return {
        git:
          git === null
            ? inherited.git
            : [...inherited.git, makeLevel(key, git, ignorecase)],
        clip:
          clip === null
            ? inherited.clip
            : [...inherited.clip, makeLevel(key, clip, ignorecase)],
      };
    })();

    levelsCache.set(key, pending);
    return pending;
  };

  /**
   * Walks `target`'s ancestors from the workspace root, per source, and returns
   * the first source that excludes one of them together with the re-inclusion
   * bases found on the way. A file verdict alone is not enough: the deepest
   * level can say `unignored` for a file while an ancestor is still excluded,
   * which is exactly how an alias slips past the lexical check.
   */
  const walkAncestors = async (
    target: string,
    inheritedBases: ReincludeBases,
  ): Promise<{ ignored: "git" | "clip" | null; bases: ReincludeBases }> => {
    const bases: ReincludeBases = { ...inheritedBases };
    let ancestor = rootBase;
    const parts = path.relative(rootBase, target).split(path.sep).slice(0, -1);
    for (const segment of parts) {
      ancestor = path.join(ancestor, segment);
      const sources = await levelsFor(path.dirname(ancestor));
      if (overrideGitignore) {
        // Shared decision and shared base under the override: the application
        // file's exclusions stay authoritative, and a re-included ancestor
        // carries both sources.
        const combined = combinedVerdict(ancestor, true, sources, bases.git);
        if (combined.verdict === "ignored") {
          return { ignored: combined.source ?? "git", bases };
        }
        if (combined.verdict === "unignored") {
          bases.git = ancestor;
          bases.clip = ancestor;
        }
        continue;
      }
      const gitVerdict = verdictOf(ancestor, true, sources.git, bases.git);
      const clipVerdict = verdictOf(ancestor, true, sources.clip, bases.clip);
      if (gitVerdict === "ignored") {
        return { ignored: "git", bases };
      }
      if (clipVerdict === "ignored") {
        return { ignored: "clip", bases };
      }
      if (gitVerdict === "unignored") {
        bases.git = ancestor;
      }
      if (clipVerdict === "unignored") {
        bases.clip = ancestor;
      }
    }
    return { ignored: null, bases };
  };

  return async (
    relPath: string,
    options: { isDirectory?: boolean } = {},
  ): Promise<EmbedVerdict> => {
    const isDirectory = options.isDirectory === true;
    const segments = relPath.split(/[\\/]+/).filter(Boolean);

    if (segments.length === 0) {
      return { ok: false, reason: "empty path" };
    }
    if (path.isAbsolute(relPath)) {
      return {
        ok: false,
        reason: "absolute path; must be relative to the project root",
      };
    }
    const hidden = hiddenSegment(segments);
    if (hidden !== undefined) {
      return { ok: false, reason: `inside ${hidden}, which is never embedded` };
    }

    const rootReal = await rootRealPromise;
    if (rootReal === undefined) {
      return { ok: false, reason: "project root is not readable" };
    }
    const { excluded, bases: inheritedBases } = await settings;
    if (excluded) {
      // An ancestor rule excludes the workspace folder itself; nothing below it
      // is re-included, not even through an ignore file in here.
      return {
        ok: false,
        reason:
          "the workspace folder is ignored by .gitignore or .reptclipignore",
      };
    }
    const absPath = path.normalize(path.join(rootReal, ...segments));
    if (absPath !== rootReal && !absPath.startsWith(rootReal + path.sep)) {
      return { ok: false, reason: "resolves outside the project root" };
    }

    // A link inside the project can point outside it; the guard has to judge
    // what the read will actually touch, not the spelling of the path.
    const resolved = await resolveRealInside(rootReal, absPath);
    if (!resolved.ok) {
      return resolved;
    }

    // The lexical name can be an alias: a link inside the project may point at
    // an ignored file or at .git. Judge the canonical target too.
    const realRel = path
      .relative(rootReal, resolved.absPath)
      .split(path.sep)
      .filter(Boolean);
    const hiddenReal = hiddenSegment(realRel);
    if (hiddenReal !== undefined) {
      return {
        ok: false,
        reason: `inside ${hiddenReal}, which is never embedded`,
      };
    }
    if (realRel.length > 0 && realRel.join("/") !== segments.join("/")) {
      const realAbs = path.join(rootBase, ...realRel);
      const realWalk = await walkAncestors(realAbs, inheritedBases);
      if (realWalk.ignored !== null) {
        return {
          ok: false,
          reason: ignoreReason(
            realWalk.ignored === "git",
            realWalk.ignored === "clip",
          ),
        };
      }
      const realSources = await levelsFor(path.dirname(realAbs));
      if (overrideGitignore) {
        const combined = combinedVerdict(
          realAbs,
          isDirectory,
          realSources,
          realWalk.bases.git,
        );
        if (combined.verdict === "ignored") {
          return {
            ok: false,
            reason: ignoreReason(
              combined.source === "git",
              combined.source === "clip",
            ),
          };
        }
      } else {
        const realGit =
          verdictOf(
            realAbs,
            isDirectory,
            realSources.git,
            realWalk.bases.git,
          ) === "ignored";
        const realClip =
          verdictOf(
            realAbs,
            isDirectory,
            realSources.clip,
            realWalk.bases.clip,
          ) === "ignored";
        if (realGit || realClip) {
          return { ok: false, reason: ignoreReason(realGit, realClip) };
        }
      }
    }

    const sources = await levelsFor(path.dirname(absPath));

    // An ignore file re-includes a directory when it negates a pattern from an
    // ancestor, and that re-inclusion carries to its contents. Walk the
    // ancestors first to find the innermost re-included directory per source,
    // then evaluate the file relative to it for shallower levels.
    // The workspace folder itself can be the re-included directory (a root rule
    // excludes `nested/build/`, `nested/.gitignore` says `!build/`, and the
    // panel is opened on `nested/build`). Starting from the inherited bases
    // keeps its files, which the walk below never revisits.
    const walk = await walkAncestors(absPath, inheritedBases);
    if (walk.ignored !== null) {
      return {
        ok: false,
        reason: ignoreReason(walk.ignored === "git", walk.ignored === "clip"),
      };
    }
    const bases = walk.bases;

    if (overrideGitignore) {
      const combined = combinedVerdict(
        absPath,
        isDirectory,
        sources,
        bases.git,
      );
      if (combined.verdict === "ignored") {
        return {
          ok: false,
          reason: ignoreReason(
            combined.source === "git",
            combined.source === "clip",
          ),
        };
      }
      return { ok: true, absPath: resolved.absPath };
    }

    const gitIgnored =
      verdictOf(absPath, isDirectory, sources.git, bases.git) === "ignored";
    const clipIgnored =
      verdictOf(absPath, isDirectory, sources.clip, bases.clip) === "ignored";
    if (gitIgnored || clipIgnored) {
      return { ok: false, reason: ignoreReason(gitIgnored, clipIgnored) };
    }

    return { ok: true, absPath: resolved.absPath };
  };
}

/**
 * Resolves a path to what the filesystem will actually touch, rejecting a link
 * that leaves the project (including a dangling one) and reporting a canonical
 * absolute path for the read.
 */
async function resolveRealInside(
  rootReal: string,
  absPath: string,
): Promise<{ ok: true; absPath: string } | { ok: false; reason: string }> {
  let probe = absPath;
  const trailing: string[] = [];
  for (;;) {
    let real: string | undefined;
    try {
      real = await fs.realpath(probe);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        return {
          ok: false,
          reason: `cannot be resolved (${(err as Error).message})`,
        };
      }
      const linkInfo = await fs.lstat(probe).catch(() => undefined);
      if (linkInfo?.isSymbolicLink()) {
        return { ok: false, reason: "resolves through a dangling link" };
      }
    }
    if (real !== undefined) {
      const resolved = trailing.length ? path.resolve(real, ...trailing) : real;
      const rel = path.relative(rootReal, resolved);
      const inside =
        rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
      return inside
        ? { ok: true, absPath: resolved }
        : { ok: false, reason: "resolves outside the project root" };
    }
    const parent = path.dirname(probe);
    if (parent === probe) {
      return { ok: false, reason: "resolves outside the project root" };
    }
    trailing.unshift(path.basename(probe));
    probe = parent;
  }
}
