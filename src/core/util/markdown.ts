// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

export function markdownLines(markdown: string): string[] {
  return markdown.replace(/\r\n?/g, "\n").split("\n");
}

/** Adds one heading level to ATX headings in Markdown. */
export function lowerMarkdownHeadings(markdown: string): string {
  const lines = markdownLines(markdown);
  let fence = "";

  return lines
    .map((line) => {
      const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        if (!fence) {
          fence = marker;
        } else if (marker[0] === fence[0] && marker.length >= fence.length) {
          fence = "";
        }
        return line;
      }
      if (fence) {
        return line;
      }

      return line.replace(
        /^([ \t]{0,3})(#{1,5})([ \t]+|$)/,
        (_match, indent, hashes, suffix) => `${indent}${hashes}#${suffix}`,
      );
    })
    .join("\n");
}

/** Whether Markdown contains a real, non-fenced ATX level-one heading. */
export function hasLevelOneMarkdownHeading(markdown: string): boolean {
  let fence = "";

  for (const line of markdownLines(markdown)) {
    const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!fence) {
        fence = marker;
      } else if (marker[0] === fence[0] && marker.length >= fence.length) {
        fence = "";
      }
      continue;
    }
    if (!fence && /^ {0,3}#(?:[ \t]+|$)/.test(line)) {
      return true;
    }
  }

  return false;
}

export function normalizeMarkdownHeadingLevel(
  markdown: string,
  targetLevel: number,
): string {
  const target = Math.max(1, Math.min(6, Math.floor(targetLevel)));
  const lines = markdownLines(markdown);
  let fence = "";
  let highestLevel: number | undefined;

  for (const line of lines) {
    const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length)
        fence = "";
      continue;
    }
    if (fence) continue;

    const heading = line.match(/^ {0,3}(#{1,6})(?:[ \t]+|$)/);
    if (heading) {
      const level = heading[1].length;
      highestLevel =
        highestLevel === undefined ? level : Math.min(highestLevel, level);
    }
  }

  if (highestLevel === undefined) return markdown;
  const shift = target - highestLevel;
  if (shift === 0) return markdown;

  fence = "";
  return lines
    .map((line) => {
      const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        if (!fence) fence = marker;
        else if (marker[0] === fence[0] && marker.length >= fence.length)
          fence = "";
        return line;
      }
      if (fence) return line;

      return line.replace(
        /^([ \t]{0,3})(#{1,6})([ \t]+|$)/,
        (_match, indent, hashes, suffix) => {
          const level = Math.max(1, Math.min(6, hashes.length + shift));
          return `${indent}${"#".repeat(level)}${suffix}`;
        },
      );
    })
    .join("\n");
}
