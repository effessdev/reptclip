// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * How many outline fingerprints are worth remembering. One entry per outlined
 * file, tiny, but a session that outlines a whole tree should not keep every
 * path for the life of the extension host. 200 covers a long conversation;
 * beyond it the oldest map is dropped, and the next `outline` of that file
 * simply records a fresh one.
 */
export const MAX_OUTLINE_HASHES = 200;

/**
 * Drops the oldest entries until the map fits the limit. Insertion order is
 * the age order: `moreContext` writes a hash when it renders a map, so the
 * first key is the least recently outlined file.
 */
export function pruneOutlineHashes(
  hashes: Map<string, string>,
  limit: number = MAX_OUTLINE_HASHES,
): void {
  while (hashes.size > limit) {
    const oldest = hashes.keys().next().value;
    if (oldest === undefined) {
      return;
    }
    hashes.delete(oldest);
  }
}
