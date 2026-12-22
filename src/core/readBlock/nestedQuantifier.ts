// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * The textbook catastrophic shape: a group repeated without bound whose body is
 * a single atom that also repeats without bound — `(a+)+`, `(a*)*`,
 * `((a+))+`. Refusing these turns the most common mistake into an immediate
 * error instead of a wait.
 *
 * The rule is deliberately narrow, and it is not what makes the feature safe.
 * `runGrep` bounds the whole search with a wall-clock timeout, which is the only
 * thing that closes the class: a shape rule cannot. Every version of this check
 * that tried to cover more also refused ordinary patterns such as
 * `(\d{1,3}\.){3}\d{1,3}` and `^https?://[\w-]+(\.[\w-]+)+…$`.
 *
 * A hand-written scan, not a regex, so the check itself stays linear.
 */
export function hasNestedQuantifier(pattern: string): boolean {
  interface Group {
    /** Atoms in the body, all branches counted together. */
    atoms: number;
    /** Some atom in the body repeats without bound. */
    anyUnbounded: boolean;
    /** The atom just before the closing parenthesis repeats without bound. */
    lastUnbounded: boolean;
  }
  const groups: Group[] = [];
  const newGroup = (): Group => ({
    atoms: 0,
    anyUnbounded: false,
    lastUnbounded: false,
  });
  groups.push(newGroup());

  const isDigit = (ch: string | undefined): boolean =>
    ch !== undefined && ch >= "0" && ch <= "9";

  /** A quantifier at `at`: where it ends, and whether it has no upper bound. */
  const quantifierAt = (
    at: number,
  ): { end: number; unbounded: boolean } | null => {
    const ch = pattern[at];
    const lazy = pattern[at + 1] === "?" ? 1 : 0;
    if (ch === "?") {
      return { end: at + 1 + lazy, unbounded: false };
    }
    if (ch === "*" || ch === "+") {
      return { end: at + 1 + lazy, unbounded: true };
    }
    if (ch !== "{") {
      return null;
    }
    let j = at + 1;
    const lowStart = j;
    while (isDigit(pattern[j])) j += 1;
    if (j === lowStart) {
      return null;
    }
    const low = pattern.slice(lowStart, j);
    if (pattern[j] === "}") {
      return { end: j + 1, unbounded: false }; // {n}
    }
    if (pattern[j] !== ",") {
      return null;
    }
    j += 1;
    const highStart = j;
    while (isDigit(pattern[j])) j += 1;
    if (pattern[j] !== "}") {
      return null;
    }
    if (j === highStart) {
      return { end: j + 1, unbounded: true }; // {n,}
    }
    return { end: j + 1, unbounded: pattern.slice(highStart, j) !== low };
  };

  let i = 0;
  while (i < pattern.length) {
    const owner = groups[groups.length - 1];
    const ch = pattern[i];

    if (ch === "\\") {
      owner.atoms += 1;
      owner.lastUnbounded = false;
      i += 2;
      continue;
    }
    if (ch === "[") {
      i += 1;
      while (i < pattern.length && pattern[i] !== "]") {
        i += pattern[i] === "\\" ? 2 : 1;
      }
      i += 1;
      owner.atoms += 1;
      owner.lastUnbounded = false;
      continue;
    }
    if (ch === "|") {
      // Alternatives add atoms to the body; a branch never makes it one atom.
      i += 1;
      continue;
    }
    if (ch === "(") {
      groups.push(newGroup());
      i += 1;
      if (pattern[i] === "?") {
        const kind = pattern[i + 1];
        if (kind === ":" || kind === "=" || kind === "!") {
          i += 2;
        } else if (kind === "<") {
          const inner = pattern[i + 2];
          if (inner === "=" || inner === "!") {
            i += 3;
          } else {
            const close = pattern.indexOf(">", i);
            i = close === -1 ? i + 1 : close + 1;
          }
        } else {
          i += 1;
        }
      }
      continue;
    }
    if (ch === ")") {
      const body = groups.pop();
      if (body === undefined) {
        i += 1;
        continue;
      }
      const quantifier = quantifierAt(i + 1);
      if (
        quantifier !== null &&
        quantifier.unbounded &&
        body.atoms === 1 &&
        body.lastUnbounded
      ) {
        return true;
      }
      const parent = groups[groups.length - 1] ?? newGroup();
      parent.atoms += 1;
      parent.lastUnbounded = body.anyUnbounded;
      parent.anyUnbounded = parent.anyUnbounded || body.anyUnbounded;
      i = quantifier === null ? i + 1 : quantifier.end;
      continue;
    }
    const quantifier = quantifierAt(i);
    if (quantifier !== null) {
      if (quantifier.unbounded) {
        owner.lastUnbounded = true;
        owner.anyUnbounded = true;
      }
      i = quantifier.end;
      continue;
    }
    owner.atoms += 1;
    owner.lastUnbounded = false;
    i += 1;
  }

  return false;
}
