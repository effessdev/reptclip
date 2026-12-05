// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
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
