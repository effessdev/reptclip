// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

const escapeRegExp = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Builds progressively more forgiving regex patterns from SEARCH lines:
 *
 * 1. Ignore trailing whitespace on each line.
 * 2. Also allow flexible leading indentation.
 * 3. Treat internal whitespace runs as equivalent.
 */
function lenientPatterns(lines: string[]): string[] {
  const trailing = "[ \\t]*";
  const escape = escapeRegExp;

  const levels = [
    (line: string) => escape(line) + trailing,

    (line: string) =>
      `[ \\t]*${escape(line.replace(/^[ \t]+/, ""))}${trailing}`,

    (line: string) => {
      const tokens = line.trim().split(/\s+/).filter(Boolean).map(escape);

      return tokens.length
        ? `[ \\t]*${tokens.join("[ \\t]+")}${trailing}`
        : "[ \\t]*";
    },
  ];

  return levels.map((perLine) => lines.map(perLine).join("\\r?\\n"));
}

/**
 * Locates SEARCH in the file content.
 *
 * Exact matches are attempted first, followed by progressively more lenient
 * whitespace matches. Ambiguous matches are rejected.
 *
 * Replacement line endings are normalized to match the matched file content.
 */
export function findMatch(
  content: string,
  search: string,
  replace: string,
  file: string,
): { index: number; text: string; replace: string; fuzzy: boolean } {
  const normalizeReplace = (matched: string, value: string): string => {
    const crlf = matched.includes("\r\n")
      ? true
      : matched.includes("\n")
        ? false
        : content.includes("\r\n");

    if (crlf) {
      return value.includes("\r\n") ? value : value.replace(/\n/g, "\r\n");
    }

    return value.includes("\r\n") ? value.replace(/\r\n/g, "\n") : value;
  };

  // Pass 0: byte-for-byte exact matching across line-ending combinations.
  const lf = search.replace(/\r\n/g, "\n");

  const bases = [search, lf, lf.replace(/\n/g, "\r\n")];

  let ambiguous = false;

  for (const base of bases) {
    for (const variant of [base, base.replace(/\r?\n+$/, "")]) {
      if (variant === "") {
        continue;
      }

      const count = content.split(variant).length - 1;

      if (count === 1) {
        return {
          index: content.indexOf(variant),
          text: variant,
          replace: normalizeReplace(variant, replace),
          fuzzy: false,
        };
      }

      if (count > 1) {
        ambiguous = true;
      }
    }
  }

  // Passes 1-3: whitespace-lenient matching, strictest first.
  const body = search.replace(/\r?\n+$/, "");

  if (body !== "") {
    const patterns = lenientPatterns(body.split(/\r?\n/));

    for (const pattern of patterns) {
      const matches = [...content.matchAll(new RegExp(pattern, "g"))];

      if (matches.length === 1) {
        const match = matches[0];

        return {
          index: match.index,
          text: match[0],
          replace: normalizeReplace(match[0], replace),
          fuzzy: true,
        };
      }

      if (matches.length > 1) {
        ambiguous = true;
      }
    }
  }

  if (ambiguous) {
    throw new Error(
      `SEARCH block for ${file} matches multiple locations. Please provide more context.`,
    );
  }

  throw new Error(`No match found for the SEARCH block in ${file}.`);
}
